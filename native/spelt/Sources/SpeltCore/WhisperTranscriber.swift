import Foundation
import WhisperKit

/// A WhisperKit model, laid out exactly as Oats stores it, so whichever app
/// downloads it first, the other finds it ready. Both variants are in Oats'
/// list (shared/src/common/asr-models.ts).
public struct WhisperModel: Sendable {
    public static let repo = "argmaxinc/whisperkit-coreml"

    /// Recognises English (and Russian when chosen). Oats' default.
    public static let turbo = WhisperModel(variant: "openai_whisper-large-v3-v20240930_turbo_632MB")
    /// Only tells Russian from English: its encoder is several times faster
    /// than turbo's, and detection always encodes a full 30 s window.
    public static let base = WhisperModel(variant: "openai_whisper-base")

    public static let all = [turbo, base]

    public let variant: String

    public init(variant: String) {
        self.variant = variant
    }

    /// Where `WhisperKit.download` (HubApi.snapshot) puts the variant under `root`.
    public func folder(root: URL) -> URL {
        root.appending(path: "models").appending(path: Self.repo).appending(path: variant)
    }

    /// The three CoreML models the pipeline loads, with their weights. The
    /// .mlmodelc folders appear early in a download, but each file lands
    /// whole (HubApi moves it in from an .incomplete copy), so a half-finished
    /// download misses at least one of these files.
    public func isPresent(root: URL) -> Bool {
        let folder = folder(root: root)
        return ["MelSpectrogram", "AudioEncoder", "TextDecoder"].allSatisfy { part in
            ["coremldata.bin", "weights/weight.bin"].allSatisfy {
                FileManager.default.fileExists(atPath: folder.appending(path: "\(part).mlmodelc/\($0)").path)
            }
        }
    }

    public func download(root: URL, progress: @escaping @Sendable (Double) -> Void) async throws {
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        let folder = try await WhisperKit.download(variant: variant, downloadBase: root, from: Self.repo) {
            progress($0.fractionCompleted)
        }
        guard folder.standardizedFileURL.path == self.folder(root: root).standardizedFileURL.path else {
            throw TranscriberError.loadFailed(folder.path)
        }
    }
}

/// Owns one WhisperKit pipeline. Calls are serialised on a private queue and
/// block the caller, like the GigaAM transcriber, so SpeechRouter stays simple.
public final class WhisperTranscriber: WhisperDecoding, @unchecked Sendable {
    private let queue = DispatchQueue(label: "spelt.whisper", qos: .userInitiated)
    private var kit: WhisperKit?

    public init() {}

    public var isLoaded: Bool { queue.sync { kit != nil } }

    public func unload() {
        queue.sync {
            guard let kit else { return }
            self.kit = nil
            try? Self.blocking { await kit.unloadModels() }
        }
    }

    /// Loads the CoreML models from `root` (the shared models folder). The
    /// first load after a new build compiles them for this Mac and can take a
    /// minute; later loads are fast.
    public func load(_ model: WhisperModel, root: URL, completion: @escaping @Sendable (Result<Void, Error>) -> Void) {
        queue.async {
            completion(Result {
                let folder = model.folder(root: root)
                guard model.isPresent(root: root) else { throw TranscriberError.loadFailed(folder.path) }
                let config = WhisperKitConfig(
                    modelFolder: folder.path,
                    tokenizerFolder: root,
                    verbose: false,
                    logLevel: .none,
                    prewarm: true,
                    load: true,
                    download: false
                )
                let kit = try Self.blocking { try await WhisperKit(config) }
                self.kit = kit
                // Warm-up: the first decode allocates buffers and is slow.
                _ = try? Self.blocking { try await Self.decode(kit, samples: [Float](repeating: 0, count: 16_000), language: .en) }
            })
        }
    }

    /// `samples` must be 16 kHz mono Float32 in [-1, 1]. Blocks the caller;
    /// safe to call from any thread except the main actor's executor.
    public func transcribeSync(samples: [Float], language: DictationLanguage) throws -> Transcription {
        try queue.sync {
            guard let kit else { throw TranscriberError.modelNotLoaded }
            return try Self.blocking { try await Self.decode(kit, samples: samples, language: language) }
        }
    }

    /// Share of English, from 0 (surely Russian) to 1 (surely English).
    /// WhisperKit reports only the probability of the winning language, so:
    /// English wins with p → p; Russian wins with p → 1 − p; any other
    /// language (Whisper hears short Russian as Ukrainian, Serbian, German…) → 0.
    public func englishShareSync(samples: [Float]) -> Float? {
        queue.sync {
            guard let kit else { return nil }
            let share = try? Self.blocking { await Self.englishShare(kit, samples: Self.padded(samples)) }
            return share ?? nil
        }
    }

    /// A little trailing silence helps Whisper finish the last word instead of
    /// dropping it; very short clips are padded to one second.
    private static func padded(_ input: [Float]) -> [Float] {
        var samples = input
        samples.append(contentsOf: [Float](repeating: 0, count: 3_200))
        if samples.count < 17_600 {
            samples.append(contentsOf: [Float](repeating: 0, count: 17_600 - samples.count))
        }
        return samples
    }

    /// Decodes one dictation with a pipeline the caller owns (Oats shares its
    /// meeting pipeline). Not reentrant per WhisperKit instance: run one at a time.
    public static func decode(_ kit: WhisperKit, samples input: [Float], language requested: DictationLanguage) async throws -> Transcription {
        let started = Date()
        let samples = Self.padded(input)

        var language = requested
        if requested == .auto {
            let share = await englishShare(kit, samples: samples)
            language = (share ?? 0) > 0.5 ? .en : .ru
        }

        let options = DecodingOptions(
            task: .transcribe,
            language: language.rawValue,
            temperature: 0,
            temperatureFallbackCount: 2,
            usePrefillPrompt: true,
            detectLanguage: false,
            skipSpecialTokens: true,
            withoutTimestamps: true,
            // No style prompt: with promptTokens WhisperKit 0.18 returns empty
            // text, and turbo punctuates well without one.
            suppressBlank: true,
            noSpeechThreshold: 0.6,
            // Dictations longer than Whisper's 30 s window are cut at pauses.
            chunkingStrategy: samples.count > 480_000 ? .vad : ChunkingStrategy.none
        )
        let results = try await kit.transcribe(audioArray: samples, decodeOptions: options)
        let text = results.map { $0.text }.joined(separator: " ")
        let ms = Int(Date().timeIntervalSince(started) * 1000)
        return Transcription(text: text, language: language.rawValue, engine: "whisper", milliseconds: ms)
    }

    /// Looks at the first 30 s only (WhisperKit trims the rest).
    private static func englishShare(_ kit: WhisperKit, samples: [Float]) async -> Float? {
        guard let (language, logProbs) = try? await kit.detectLangauge(audioArray: samples) else {
            return nil
        }
        let p = min(1, max(0, exp(logProbs[language] ?? 0)))
        return language == "en" ? p : language == "ru" ? 1 - p : 0
    }

    /// Runs async WhisperKit work from a GCD queue and waits for it. Never call
    /// on a Swift-concurrency thread: blocking one can starve the pool.
    private static func blocking<T>(_ body: @escaping @Sendable () async throws -> T) throws -> T {
        let done = DispatchSemaphore(value: 0)
        let box = ResultBox<T>()
        Task.detached(priority: .userInitiated) {
            do { box.result = .success(try await body()) } catch { box.result = .failure(error) }
            done.signal()
        }
        done.wait()
        return try box.result!.get()
    }
}

private final class ResultBox<T>: @unchecked Sendable {
    public var result: Result<T, Error>?
}
