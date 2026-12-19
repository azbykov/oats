import AppKit
import ApplicationServices
import Foundation
import SpeltCore
import WhisperKit

// Dictation inside `listen`: hold a key, speak, the text lands where the cursor
// is. The engine is SpeltCore, the same code as Spelt.app; this file adapts it
// to the sidecar. Whisper is the pipeline `listen` already holds for meetings,
// so the big model is loaded once: dictations go to the front of its queue.
// Russian goes to GigaAM (on the CPU), which doesn't wait for Whisper at all.
//
// stdin  — control frame (kind 4), JSON:
//            {type: "dictation", enabled, holdKey, language, russianEngine, inputDeviceUID, sounds}
// stdout — {type: "dictation-status", status: off | loading | ready | missing | error, missing?, message?, accessibility}
//          {type: "dictation-ui", ui: recording | transcribing | hide | flash, locked?, text?, seconds?}
//          {type: "dictation-level", level}
//          {type: "dictation-text", text, engine, language, ms, audioMs, app, appId, category}
//          or {type: "dictation-text", secure: true} after typing into a password field
//
// Self test: {type: "dictation-file", path, appId?} recognises a file the way a dictation
// would be (same settings, same queue, the rules for that app) and reports dictation-text,
// inserting nothing.

struct DictationConfig: Decodable, Sendable, Equatable {
    var enabled: Bool
    var holdKey: String?
    var language: String?
    var russianEngine: String?
    var inputDeviceUID: String?
    var sounds: Bool?
    /// Dictionary, replacements and styles, applied before the text is typed.
    var rules: TextRules?
}

/// Hands Whisper dictations to the `listen` worker and waits for the text.
final class SharedWhisper: WhisperDecoding, @unchecked Sendable {
    private let jobs: Jobs

    init(jobs: Jobs) { self.jobs = jobs }

    func transcribeSync(samples: [Float], language: DictationLanguage) throws -> Transcription {
        let done = DispatchSemaphore(value: 0)
        let box = Box()
        let jobs = self.jobs
        Task {
            await jobs.push(dictation: DictationJob(samples: samples, language: language) { result in
                box.result = result
                done.signal()
            })
        }
        done.wait()
        return try box.result!.get()
    }

    private final class Box: @unchecked Sendable {
        var result: Result<Transcription, Error>?
    }
}

struct DictationJob: Sendable {
    let samples: [Float]
    let language: DictationLanguage
    let done: @Sendable (Result<Transcription, Error>) -> Void
}

/// Sends what the user should see to Oats, which draws the pill.
final class EventUI: DictationUI {
    private var lastLevelAt = Date.distantPast

    func showRecording(locked: Bool) { emit(["type": "dictation-ui", "ui": "recording", "locked": locked]) }
    func showTranscribing() { emit(["type": "dictation-ui", "ui": "transcribing"]) }
    func hide() { emit(["type": "dictation-ui", "ui": "hide"]) }
    func flash(_ text: String, seconds: Double) {
        emit(["type": "dictation-ui", "ui": "flash", "text": text, "seconds": seconds])
    }

    func level(_ value: Float) {
        // ~20 a second is plenty for the animation.
        let now = Date()
        guard now.timeIntervalSince(lastLevelAt) >= 0.05 else { return }
        lastLevelAt = now
        emit(["type": "dictation-level", "level": Double(value)])
    }
}

final class ConfigSettings: DictationSettings {
    var config: DictationConfig

    init(_ config: DictationConfig) { self.config = config }

    var language: DictationLanguage { DictationLanguage(rawValue: config.language ?? "") ?? .auto }
    var russianEngine: RussianEngine { RussianEngine(rawValue: config.russianEngine ?? "") ?? .gigaam }
    var inputDeviceUID: String? { config.inputDeviceUID }
    var soundsEnabled: Bool { config.sounds ?? true }
    var holdKey: HoldKey { HoldKey(rawValue: config.holdKey ?? "") ?? .rightOption }
    var rules: TextRules { config.rules ?? TextRules() }
}

/// Owns the dictation pieces; lives on the main thread, where the key tap,
/// timers and the pasteboard work.
@MainActor
final class Dictation {
    private let models: SpeltCore.ModelManager
    private let router: SpeechRouter
    private let recorder = AudioRecorder()
    private let ui = EventUI()
    private var settings: ConfigSettings?
    private var keys: HoldKeyMonitor?
    private var controller: DictationController?
    private var permissionTimer: Timer?
    private var loaded = false
    private var loading = false
    /// Bumped by stop(), so a load that finishes after dictation was turned off is dropped.
    private var generation = 0
    private var lastStatus: String?

    /// Shared with the meeting, which uses it for Russian too (MeetingGigaAM.swift).
    private let gigaam: SharedGigaAM

    init(modelsRoot: URL, whisper: WhisperDecoding, gigaam: SharedGigaAM) {
        models = SpeltCore.ModelManager(root: modelsRoot)
        self.gigaam = gigaam
        router = SpeechRouter(whisper: whisper, gigaam: gigaam.model)
    }

    /// What dictation needs on disk besides the meeting model.
    func missingModels() -> [String] {
        var missing: [String] = []
        if !models.isPresent(Models.gigaam) { missing.append("gigaam") }
        if !WhisperModel.base.isPresent(root: models.root) { missing.append("whisper-base") }
        return missing
    }

    func configure(_ config: DictationConfig) {
        guard config.enabled else {
            stop()
            status("off")
            return
        }
        if let settings {
            settings.config = config
        } else {
            settings = ConfigSettings(config)
        }
        guard let settings else { return }

        let missing = missingModels()
        guard missing.isEmpty else {
            stop()
            lastStatus = nil
            emit(["type": "dictation-status", "status": "missing", "missing": missing, "accessibility": AXIsProcessTrusted()])
            return
        }

        if controller == nil {
            let controller = DictationController(
                recorder: recorder, router: router, ui: ui, settings: settings,
                isEngineReady: { [weak self] in self?.loaded ?? false })
            controller.onText = { d in
                // Typed into a password field: say only that it happened, without the text or the app.
                guard !d.app.secure else {
                    emit(["type": "dictation-text", "secure": true])
                    return
                }
                emit(["type": "dictation-text", "text": d.text, "engine": d.transcription.engine,
                      "language": d.transcription.language ?? "", "ms": d.transcription.milliseconds,
                      "audioMs": Int(d.audioSeconds * 1000), "app": d.app.name ?? "", "appId": d.app.bundleID ?? "",
                      "category": d.app.category.rawValue])
            }
            self.controller = controller
        }
        if let keys {
            keys.holdKey = settings.holdKey
        } else {
            let keys = HoldKeyMonitor(holdKey: settings.holdKey)
            keys.onPress = { [weak self] t in self?.controller?.keyPressed(at: t) }
            keys.onRelease = { [weak self] t in self?.controller?.keyReleased(at: t) }
            keys.onOtherKey = { [weak self] in self?.controller?.otherKeyPressed() }
            keys.onEscape = { [weak self] in self?.controller?.escapePressed() ?? false }
            self.keys = keys
        }
        startKeys()
        load()
    }

    /// The key tap needs Accessibility, granted to Oats (macOS asks the app
    /// that started this process). Retry until it's there.
    private func startKeys() {
        guard let keys, !keys.isRunning else { return }
        if keys.start() {
            permissionTimer?.invalidate()
            permissionTimer = nil
            report()
            return
        }
        report()
        guard permissionTimer == nil else { return }
        permissionTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.startKeys() }
        }
    }

    private func load() {
        guard !loaded, !loading else { return }
        loading = true
        report()
        let root = models.root
        let gigaamFolder = models.directory(Models.gigaam)
        let router = self.router
        let current = generation
        // Two loads, then back on the main thread.
        let group = DispatchGroup()
        let errors = ErrorBox()
        group.enter()
        router.detector.load(.base, root: root) { result in
            if case .failure(let error) = result { errors.add(error) }
            group.leave()
        }
        group.enter()
        gigaam.need(.dictation, directory: gigaamFolder) { result in
            if case .failure(let error) = result { errors.add(error) }
            group.leave()
        }
        group.notify(queue: .main) { [weak self] in
            MainActor.assumeIsolated {
                guard let self, self.generation == current else { return }
                self.loading = false
                if let error = errors.first {
                    self.status("error", message: error.localizedDescription)
                    return
                }
                self.loaded = true
                self.report()
            }
        }
    }

    func transcribeFile(_ path: String, appId: String?) {
        guard loaded, let settings else {
            emit(["type": "dictation-status", "status": "error", "message": "dictation is not ready"])
            return
        }
        let samples: [Float]
        do {
            samples = try AudioMath.loadFile(URL(fileURLWithPath: path))
        } catch {
            emit(["type": "dictation-status", "status": "error", "message": error.localizedDescription])
            return
        }
        let rules = settings.rules
        router.transcribe(samples: samples, language: settings.language, russianEngine: settings.russianEngine) { result in
            switch result {
            case .success(let t):
                let category = AppCategory.of(bundleID: appId, windowTitle: nil)
                let clean = TextCleanup.clean(t.text)
                emit(["type": "dictation-text", "text": clean.isEmpty ? "" : rules.apply(clean, category: category),
                      "engine": t.engine, "language": t.language ?? "", "ms": t.milliseconds,
                      "audioMs": samples.count / 16, "category": category.rawValue, "inserted": false])
            case .failure(let error):
                emit(["type": "dictation-status", "status": "error", "message": error.localizedDescription])
            }
        }
    }

    private func stop() {
        permissionTimer?.invalidate()
        permissionTimer = nil
        keys?.stop()
        generation += 1
        if loaded || loading {
            // Keep the detector only while dictation is on, GigaAM while dictation or a Russian meeting is.
            router.detector.unload()
            gigaam.release(.dictation)
            loaded = false
            loading = false
        }
    }

    private func report() {
        status(loaded ? "ready" : "loading")
    }

    private func status(_ value: String, message: String? = nil) {
        let key = "\(value)|\(message ?? "")|\(AXIsProcessTrusted())"
        guard key != lastStatus else { return }
        lastStatus = key
        var event: [String: Any] = ["type": "dictation-status", "status": value, "accessibility": AXIsProcessTrusted()]
        if let message { event["message"] = message }
        emit(event)
    }
}

private final class ErrorBox: @unchecked Sendable {
    private let lock = NSLock()
    private var errors: [Error] = []
    func add(_ error: Error) { lock.withLock { errors.append(error) } }
    var first: Error? { lock.withLock { errors.first } }
}

// MARK: prepare-dictation

/// Downloads what dictation needs besides the meeting model: GigaAM (Russian)
/// and the small Whisper that tells Russian from English. Same JSON progress
/// lines as prepare-asr. `gigaamOnly`: just GigaAM, for Russian meetings.
func runPrepareDictation(_ f: [String: String], gigaamOnly: Bool = false) async throws {
    let root = URL(fileURLWithPath: try requireFlag(f, "models-dir"), isDirectory: true)
    let models = SpeltCore.ModelManager(root: root)
    let gigaamBytes = Double(Models.gigaam.totalBytes)
    let baseBytes = gigaamOnly ? 0 : 145_000_000.0
    let total = gigaamBytes + baseBytes

    if !gigaamOnly, !WhisperModel.base.isPresent(root: root) {
        try await WhisperModel.base.download(root: root) { fraction in
            emit(["type": "progress", "stage": "download", "fraction": fraction * baseBytes / total])
        }
    }
    if !models.isPresent(Models.gigaam) {
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
            DispatchQueue.main.async {
                models.download([Models.gigaam], progress: { fraction in
                    emit(["type": "progress", "stage": "download", "fraction": (baseBytes + fraction * gigaamBytes) / total])
                }, completion: { done.resume(with: $0) })
            }
        }
    }
    emit(["type": "ready"])
}
