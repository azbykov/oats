import Foundation
import SpeltCore
import WhisperKit

// Local streaming transcription with WhisperKit (MIT, CoreML on the Neural Engine).
//
// Whisper is not a streaming model, so `listen` segments each channel with a
// lightweight energy VAD: while someone is talking it re-transcribes the open
// utterance about once a second ("partial"), and when they pause it transcribes
// the whole utterance once more and commits it ("final").
//
// stdin  — binary frames: [kind u8][channel u8][length u32 LE][payload]
//            kind 1 audio: payload is 16 kHz mono Int16 LE PCM
//            kind 2 reset: a new recording session starts at t = 0 for this channel
//            kind 3 flush: the user stopped; finalise any open utterance
//            kind 4 control: JSON. {type: "meeting", language, wordsChannels, russianEngine}
//                   changes the meeting settings without reloading the model; with language
//                   "ru" and russianEngine "gigaam" the meeting goes to GigaAM (MeetingGigaAM.swift);
//                   {type: "dictation", …} turns dictation on or off (Dictate.swift)
//                   {type: "load-whisper"} starts loading Whisper when it was held with --whisper later
// stdout — JSON lines: {type: ready | partial | final | error, channel, text, startMs, endMs, engine}
//          "ready" comes once an engine for the meeting is loaded: Whisper, or GigaAM for a Russian
//          meeting on GigaAM, which doesn't wait for Whisper (it keeps loading behind it)
//          {type: "engine", engine, message} when GigaAM was asked for but couldn't load
//          finals on channels listed in --words-channels also carry words:
//          [{w, s, e}] (ms) so the app can split a line at speaker changes

let sampleRate = 16_000
let whisperRepo = "argmaxinc/whisperkit-coreml"

/// Where `WhisperKit.download` (HubApi.snapshot) stores a model variant.
func modelFolder(_ variant: String, base: URL) -> URL {
    base.appending(path: "models").appending(path: whisperRepo).appending(path: variant)
}

func requireFlag(_ f: [String: String], _ name: String) throws -> String {
    guard let v = f[name], !v.isEmpty else { throw CLIError(description: "--\(name) is required") }
    return v
}

func makeWhisper(variant: String, base: URL, prewarm: Bool) async throws -> WhisperKit {
    let folder = modelFolder(variant, base: base)
    guard FileManager.default.fileExists(atPath: folder.path) else {
        throw CLIError(description: "model \(variant) is not downloaded")
    }
    let config = WhisperKitConfig(
        modelFolder: folder.path,
        tokenizerFolder: base,
        verbose: false,
        logLevel: .none,
        prewarm: prewarm,
        load: true,
        download: false
    )
    return try await WhisperKit(config)
}

// MARK: prepare-asr

func runPrepare(_ f: [String: String]) async throws {
    let variant = try requireFlag(f, "model")
    let base = URL(fileURLWithPath: try requireFlag(f, "models-dir"), isDirectory: true)
    try FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)

    var lastReported = -1
    let folder = try await WhisperKit.download(variant: variant, downloadBase: base, from: whisperRepo) { progress in
        let pct = Int(progress.fractionCompleted * 100)
        if pct != lastReported {
            lastReported = pct
            emit(["type": "progress", "stage": "download", "fraction": progress.fractionCompleted])
        }
    }
    guard folder.standardizedFileURL.path == modelFolder(variant, base: base).standardizedFileURL.path else {
        throw CLIError(description: "unexpected model location \(folder.path)")
    }
    // First load compiles the CoreML models for this Mac and fetches the tokenizer;
    // doing it here keeps the first recording from stalling.
    emit(["type": "progress", "stage": "compile", "fraction": 1.0])
    _ = try await makeWhisper(variant: variant, base: base, prewarm: true)
    emit(["type": "ready", "modelFolder": folder.path])
}

// MARK: prewarm-asr

/// Compiles a downloaded model without touching the network. The compiled cache
/// doesn't survive a new oats-audio build, so the app runs this after an update.
func runPrewarm(_ f: [String: String]) async throws {
    let variant = try requireFlag(f, "model")
    let base = URL(fileURLWithPath: try requireFlag(f, "models-dir"), isDirectory: true)
    _ = try await makeWhisper(variant: variant, base: base, prewarm: true)
    emit(["type": "ready", "model": variant])
}

// MARK: listen

/// Energy-based voice activity detection over 30 ms frames.
final class Channel {
    static let frame = 480
    static let preroll = 10 // frames kept before speech onset
    static let onsetFrames = 3
    static let endSilenceFrames = 23 // ~700 ms pause ends an utterance
    static let maxFrames = 20 * sampleRate / frame // force a cut after 20 s

    let id: UInt8
    var sessionSample = 0 // samples received this session
    var carry: [Float] = [] // incomplete frame
    var buffer: [Float] = [] // preroll or the open utterance
    var bufferStart = 0 // session sample index of buffer[0]
    var frameEnergy: [Float] = []
    var inSpeech = false
    var loudRun = 0
    var silentRun = 0
    var noiseFloor: Float = 0.002
    var lastPartialAt = Date.distantPast

    init(id: UInt8) { self.id = id }

    func reset() {
        sessionSample = 0
        carry = []
        buffer = []
        bufferStart = 0
        frameEnergy = []
        inSpeech = false
        loudRun = 0
        silentRun = 0
        lastPartialAt = .distantPast
    }

    /// Returns utterances that ended while consuming `samples`.
    func feed(_ samples: [Float]) -> [Utterance] {
        var done: [Utterance] = []
        carry += samples
        var offset = 0
        while carry.count - offset >= Channel.frame {
            let frame = Array(carry[offset ..< offset + Channel.frame])
            offset += Channel.frame
            if let u = consume(frame) { done.append(u) }
        }
        carry.removeFirst(offset)
        return done
    }

    private func consume(_ frame: [Float]) -> Utterance? {
        var sum: Float = 0
        for v in frame { sum += v * v }
        let rms = (sum / Float(frame.count)).squareRoot()
        // Speech must clear the room's noise floor; the low minimum keeps quiet
        // built-in mics (no gain control) from never triggering.
        let threshold = max(0.003, noiseFloor * 3)
        let loud = rms > threshold

        buffer += frame
        frameEnergy.append(rms)
        sessionSample += frame.count

        if !inSpeech {
            if !loud { noiseFloor = noiseFloor * 0.95 + rms * 0.05 }
            loudRun = loud ? loudRun + 1 : 0
            if loudRun >= Channel.onsetFrames {
                inSpeech = true
                silentRun = 0
            } else {
                trim(keepFrames: Channel.preroll + Channel.onsetFrames)
            }
            return nil
        }

        silentRun = loud ? 0 : silentRun + 1
        if silentRun >= Channel.endSilenceFrames {
            inSpeech = false
            loudRun = 0
            // Keep ~150 ms of the trailing silence so the last word isn't clipped.
            return cut(atFrame: frameEnergy.count - silentRun + 5)
        }
        if frameEnergy.count >= Channel.maxFrames {
            // Cut a long monologue at the quietest frame of the last 3 seconds.
            let window = 100
            let from = frameEnergy.count - window
            let quietest = (from ..< frameEnergy.count).min { frameEnergy[$0] < frameEnergy[$1] } ?? frameEnergy.count
            return cut(atFrame: quietest)
        }
        return nil
    }

    private func trim(keepFrames: Int) {
        let drop = frameEnergy.count - keepFrames
        guard drop > 0 else { return }
        buffer.removeFirst(drop * Channel.frame)
        frameEnergy.removeFirst(drop)
        bufferStart += drop * Channel.frame
    }

    private func cut(atFrame f: Int) -> Utterance {
        let end = min(f, frameEnergy.count) * Channel.frame
        let u = Utterance(channel: id, startSample: bufferStart, audio: Array(buffer[0 ..< end]), final: true)
        buffer.removeFirst(end)
        frameEnergy.removeFirst(min(f, frameEnergy.count))
        bufferStart += end
        return u
    }

    /// Open utterance so far, for a partial result.
    func snapshot() -> Utterance? {
        guard inSpeech, buffer.count >= sampleRate else { return nil }
        return Utterance(channel: id, startSample: bufferStart, audio: buffer, final: false)
    }

    /// Ends any open utterance (user pressed stop).
    func flush() -> Utterance? {
        defer {
            buffer = []
            frameEnergy = []
            bufferStart = sessionSample
            inSpeech = false
            loudRun = 0
        }
        guard inSpeech, !buffer.isEmpty else { return nil }
        return Utterance(channel: id, startSample: bufferStart, audio: buffer, final: true)
    }
}

struct Utterance: Sendable {
    let channel: UInt8
    let startSample: Int
    let audio: [Float]
    let final: Bool
}

enum Job: Sendable {
    case meeting(Utterance)
    case dictation(DictationJob)
}

/// Dictations go first: someone is waiting with the cursor in a field. Then
/// meeting finals in order; only the newest partial per channel is kept.
actor Jobs {
    private var dictations: [DictationJob] = []
    private var finals: [Utterance] = []
    private var partials: [UInt8: Utterance] = [:]
    private var closed = false
    private var waiter: CheckedContinuation<Void, Never>?

    func push(_ u: Utterance) {
        if u.final {
            finals.append(u)
            partials[u.channel] = nil
        } else {
            partials[u.channel] = u
        }
        wake()
    }

    func push(dictation job: DictationJob) {
        dictations.append(job)
        wake()
    }

    /// The next job, waiting for one; nil once closed and drained.
    func next() async -> Job? {
        while true {
            if !dictations.isEmpty { return .dictation(dictations.removeFirst()) }
            if !finals.isEmpty { return .meeting(finals.removeFirst()) }
            if let key = partials.keys.sorted().first, let u = partials.removeValue(forKey: key) { return .meeting(u) }
            if closed { return nil }
            await withCheckedContinuation { waiter = $0 }
        }
    }

    func close() {
        closed = true
        wake()
    }

    private func wake() {
        waiter?.resume()
        waiter = nil
    }
}

/// Meeting language, word-timing channels and the engine for Russian; a control frame changes them.
final class MeetingConfig: @unchecked Sendable {
    private let lock = NSLock()
    private var language: String?
    private var wordChannels: Set<UInt8>
    private var russianEngine: String

    init(language: String?, wordChannels: Set<UInt8>, russianEngine: String?) {
        self.language = language
        self.wordChannels = wordChannels
        self.russianEngine = russianEngine ?? "whisper"
    }

    var current: (language: String?, wordChannels: Set<UInt8>) { lock.withLock { (language, wordChannels) } }

    /// The meeting is Russian and the app asked for GigaAM.
    var wantsGigaAM: Bool { lock.withLock { language == "ru" && russianEngine == "gigaam" } }

    func set(language: String?, wordChannels: Set<UInt8>, russianEngine: String?) {
        lock.withLock {
            self.language = language
            self.wordChannels = wordChannels
            self.russianEngine = russianEngine ?? "whisper"
        }
    }
}

/// Loads GigaAM while the meeting wants it and frees it (unless dictation holds it) when not.
/// `loaded` runs once the meeting can go to GigaAM; `failed` when it can't and Whisper takes it.
func applyMeetingEngine(
    _ meeting: MeetingConfig,
    gigaam: SharedGigaAM,
    directory: URL,
    loaded: @escaping @Sendable () -> Void,
    failed: @escaping @Sendable () -> Void
) {
    guard meeting.wantsGigaAM else {
        gigaam.release(.meeting)
        return
    }
    gigaam.need(.meeting, directory: directory) { result in
        switch result {
        case .success:
            loaded()
        case .failure(let error) where !(error is CancellationError):
            emit(["type": "engine", "engine": "whisper", "message": "GigaAM: \(error.localizedDescription)"])
            failed()
        case .failure:
            break
        }
    }
}

/// The listener's Whisper, loaded in the background so a meeting on GigaAM starts without it.
final class WhisperSlot: @unchecked Sendable {
    private let lock = NSLock()
    private var whisper: WhisperKit?
    private var started = false

    var loaded: WhisperKit? { lock.withLock { whisper } }

    /// Starts loading, once; `then` runs when it's in. A model that won't load ends the
    /// process, as it did when the listener loaded it before anything else.
    func load(variant: String, base: URL, then: @escaping @Sendable () -> Void) {
        let first = lock.withLock {
            defer { started = true }
            return !started
        }
        guard first else { return }
        Task {
            do {
                let model = try await makeWhisper(variant: variant, base: base, prewarm: false)
                lock.withLock { whisper = model }
                then()
            } catch {
                FileHandle.standardError.write(Data("oats-audio: \(error)\n".utf8))
                exit(1)
            }
        }
    }

    func wait() async -> WhisperKit {
        while true {
            if let whisper = loaded { return whisper }
            try? await Task.sleep(for: .milliseconds(50))
        }
    }

    /// Waits for Whisper; nil as soon as `instead` says another engine will do.
    func wait(unless instead: () -> Bool) async -> WhisperKit? {
        while true {
            if let whisper = loaded { return whisper }
            if instead() { return nil }
            try? await Task.sleep(for: .milliseconds(50))
        }
    }
}

/// Runs its body the first time only: "ready" is announced once.
final class Once: @unchecked Sendable {
    private let lock = NSLock()
    private var done = false

    func run(_ body: () -> Void) {
        let first = lock.withLock {
            defer { done = true }
            return !done
        }
        if first { body() }
    }
}

// How often to re-transcribe the open utterance for partial text, on this computer. GigaAM runs
// on the CPU and decodes everything since the last pause each time, so on a slow Mac partials alone
// could keep it busy: its speed is measured, partials take at most a quarter of the time, and stop
// when even finals need half of real time. Whisper runs on the Neural Engine and keeps one a second.
// Same rule as shared/src/common/partials.ts (the Node sidecar): keep them in step.

let partialBudget = 0.25
let noPartialsAbove = 0.5

/// Seconds between partials, or nil for none. `open`: seconds in the open utterance; `rtf`: measured
/// seconds of work per second of audio; `growing`: the engine gets slower as the utterance grows.
func partialInterval(open: Double, rtf: Double?, growing: Bool) -> Double? {
    let base = growing ? max(1, open / 4) : 1
    guard let rtf else { return base }
    if rtf > noPartialsAbove { return nil }
    return max(base, rtf * open / partialBudget)
}

/// Seconds of work per second of audio, smoothed over the last decodes.
final class EngineSpeed: @unchecked Sendable {
    private let lock = NSLock()
    private var rtf: Double?

    func record(seconds: Double, audioSeconds: Double) {
        // Very short clips are mostly fixed overhead and would overstate it.
        guard audioSeconds >= 1 else { return }
        let r = seconds / audioSeconds
        lock.withLock { rtf = rtf.map { $0 * 0.8 + r * 0.2 } ?? r }
    }

    var current: Double? { lock.withLock { rtf } }
}

/// "multi" or empty means: detect the language.
func meetingLanguage(_ value: String?) -> String? {
    value.flatMap { $0 == "multi" || $0.isEmpty ? nil : $0 }
}

func meetingOptions(language: String?, final: Bool, words: Bool) -> DecodingOptions {
    var options = DecodingOptions(
        language: language,
        temperatureFallbackCount: final ? 2 : 0,
        usePrefillPrompt: true,
        detectLanguage: language == nil,
        skipSpecialTokens: true,
        withoutTimestamps: !words,
        suppressBlank: true,
        noSpeechThreshold: 0.6
    )
    options.wordTimestamps = words
    return options
}

// Whisper's well-known hallucinations on silence or music.
let hallucinations = [
    "продолжение следует", "субтитры", "редактор субтитров", "спасибо за просмотр", "подписывайтесь",
    "thank you for watching", "thanks for watching", "amara.org", "please subscribe",
]

func clean(_ text: String) -> String? {
    var t = text.trimmingCharacters(in: .whitespacesAndNewlines)
    t = t.replacingOccurrences(of: #"\[[^\]]*\]|\([^)]*\)"#, with: "", options: .regularExpression)
        .trimmingCharacters(in: .whitespacesAndNewlines)
    guard t.rangeOfCharacter(from: .letters) != nil else { return nil }
    let lower = t.lowercased()
    if hallucinations.contains(where: { lower.contains($0) }) { return nil }
    return t
}

/// Reads framed messages from stdin on a background thread.
func stdinFrames() -> AsyncStream<(kind: UInt8, channel: UInt8, payload: Data)> {
    AsyncStream { continuation in
        Thread {
            let input = FileHandle.standardInput
            func read(_ n: Int) -> Data? {
                var data = Data()
                while data.count < n {
                    let chunk = input.readData(ofLength: n - data.count)
                    if chunk.isEmpty { return nil }
                    data += chunk
                }
                return data
            }
            while let header = read(6) {
                let kind = header[0]
                let channel = header[1]
                let length = Int(header[2]) | Int(header[3]) << 8 | Int(header[4]) << 16 | Int(header[5]) << 24
                guard let payload = length > 0 ? read(length) : Data() else { break }
                continuation.yield((kind, channel, payload))
            }
            continuation.finish()
        }.start()
    }
}

func runListen(_ f: [String: String]) async throws {
    let variant = try requireFlag(f, "model")
    let base = URL(fileURLWithPath: try requireFlag(f, "models-dir"), isDirectory: true)
    // Word alignment costs extra decoder work, so only compute it where it's used.
    let meeting = MeetingConfig(
        language: meetingLanguage(f["language"]),
        wordChannels: Set((f["words-channels"] ?? "").split(separator: ",").compactMap { UInt8($0) }),
        russianEngine: f["russian-engine"]
    )
    let ready = Once()
    let announce: @Sendable () -> Void = { ready.run { emit(["type": "ready", "model": variant]) } }
    let whisper = WhisperSlot()
    let loadWhisper: @Sendable () -> Void = { whisper.load(variant: variant, base: base, then: announce) }
    let gigaam = SharedGigaAM()
    let gigaamFolder = SpeltCore.ModelManager(root: base).directory(Models.gigaam)
    // A meeting on GigaAM is ready once GigaAM is; if GigaAM can't load, it waits for Whisper.
    let applyEngine: @Sendable () -> Void = {
        applyMeetingEngine(meeting, gigaam: gigaam, directory: gigaamFolder, loaded: announce, failed: loadWhisper)
    }
    applyEngine()
    // "later": the app is still compiling this model (prewarm-asr) and sends {type: "load-whisper"}
    // when it's done, so the two don't compile it at once.
    if f["whisper"] != "later" { loadWhisper() }

    let jobs = Jobs()
    let gigaamSpeed = EngineSpeed()
    let dictation = await MainActor.run { Dictation(modelsRoot: base, whisper: SharedWhisper(jobs: jobs), gigaam: gigaam) }

    let worker = Task {
        while let job = await jobs.next() {
            switch job {
            case .dictation(let d):
                do {
                    let model = await whisper.wait()
                    d.done(.success(try await WhisperTranscriber.decode(model, samples: d.samples, language: d.language)))
                } catch {
                    d.done(.failure(error))
                }
            case .meeting(let u):
                let (language, wordChannels) = meeting.current
                let words = u.final && wordChannels.contains(u.channel)
                // Russian through GigaAM once it's loaded; Whisper until then, once that is.
                let onGigaAM = { meeting.wantsGigaAM && gigaam.isLoaded }
                let model = onGigaAM() ? nil : await whisper.wait(unless: onGigaAM)
                guard let model else {
                    let started = Date()
                    let (text, timed) = transcribeWithGigaAM(gigaam.model, u, words: words)
                    gigaamSpeed.record(seconds: Date().timeIntervalSince(started), audioSeconds: Double(u.audio.count) / Double(sampleRate))
                    var event: [String: Any] = [
                        "type": u.final ? "final" : "partial",
                        "channel": Int(u.channel),
                        "text": text ?? "",
                        "startMs": u.startSample * 1000 / sampleRate,
                        "endMs": (u.startSample + u.audio.count) * 1000 / sampleRate,
                        "language": "ru",
                        "engine": "gigaam",
                    ]
                    if let timed { event["words"] = timed }
                    if u.final || text != nil { emit(event) }
                    continue
                }
                let results = (try? await model.transcribe(
                    audioArray: u.audio,
                    decodeOptions: meetingOptions(language: language, final: u.final, words: words)
                )) ?? []
                let text = clean(results.map(\.text).joined(separator: " "))
                var event: [String: Any] = [
                    "type": u.final ? "final" : "partial",
                    "channel": Int(u.channel),
                    "text": text ?? "",
                    "startMs": u.startSample * 1000 / sampleRate,
                    "endMs": (u.startSample + u.audio.count) * 1000 / sampleRate,
                    "engine": "whisper",
                ]
                if let lang = results.first?.language { event["language"] = lang }
                if words, text != nil {
                    let offsetMs = u.startSample * 1000 / sampleRate
                    var list: [[String: Any]] = []
                    for segment in results.flatMap(\.segments) {
                        for w in segment.words ?? [] {
                            let start: Int = offsetMs + Int(w.start * 1000)
                            let end: Int = offsetMs + Int(w.end * 1000)
                            list.append(["w": w.word, "s": start, "e": end])
                        }
                    }
                    event["words"] = list
                }
                if u.final || text != nil { emit(event) }
            }
        }
    }

    var channels: [UInt8: Channel] = [:]
    for await (kind, id, payload) in stdinFrames() {
        if kind == 4 {
            await control(payload, meeting: meeting, dictation: dictation, meetingChanged: applyEngine, loadWhisper: loadWhisper)
            continue
        }
        let channel = channels[id] ?? Channel(id: id)
        channels[id] = channel
        switch kind {
        case 1:
            let samples: [Float] = payload.withUnsafeBytes { raw in
                raw.bindMemory(to: Int16.self).map { Float(Int16(littleEndian: $0)) / 32768 }
            }
            for u in channel.feed(samples) { await jobs.push(u) }
            // Partials spaced by this Mac's speed with GigaAM, none on one too slow for them.
            let open = Double(channel.buffer.count) / Double(sampleRate)
            let useGigaAM = meeting.wantsGigaAM && gigaam.isLoaded
            if let interval = useGigaAM ? partialInterval(open: open, rtf: gigaamSpeed.current, growing: true) : 1.0,
               Date().timeIntervalSince(channel.lastPartialAt) > interval, let snap = channel.snapshot() {
                channel.lastPartialAt = Date()
                await jobs.push(snap)
            }
        case 2:
            channel.reset()
        case 3:
            if let u = channel.flush() { await jobs.push(u) }
        default:
            break
        }
    }

    // stdin closed: finish what's queued, then exit.
    await MainActor.run { dictation.configure(DictationConfig(enabled: false)) }
    for channel in channels.values {
        if let u = channel.flush() { await jobs.push(u) }
    }
    await jobs.close()
    await worker.value
}

private struct Control: Decodable {
    let type: String
    let language: String?
    let wordsChannels: [UInt8]?
    let russianEngine: String?
    let path: String?
    let appId: String?
}

private func control(
    _ payload: Data,
    meeting: MeetingConfig,
    dictation: Dictation,
    meetingChanged: () -> Void,
    loadWhisper: () -> Void
) async {
    guard let message = try? JSONDecoder().decode(Control.self, from: payload) else {
        emit(["type": "error", "message": "bad control frame"])
        return
    }
    switch message.type {
    case "meeting":
        meeting.set(
            language: meetingLanguage(message.language),
            wordChannels: Set(message.wordsChannels ?? []),
            russianEngine: message.russianEngine
        )
        meetingChanged()
    case "dictation":
        guard let config = try? JSONDecoder().decode(DictationConfig.self, from: payload) else {
            emit(["type": "error", "message": "bad dictation settings"])
            return
        }
        await MainActor.run { dictation.configure(config) }
    case "load-whisper":
        loadWhisper()
    case "dictation-file":
        guard let path = message.path else { return }
        await MainActor.run { dictation.transcribeFile(path, appId: message.appId) }
    default:
        break
    }
}
