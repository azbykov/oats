import CSherpa
import Foundation

/// GigaAM v3 (Russian, with punctuation) through sherpa-onnx.
/// The model files live in one directory: encoder, decoder, joiner, tokens.
/// Sendable because every use of the recognizer goes through `queue`.
public final class GigaAMTranscriber: @unchecked Sendable {
    private let queue = DispatchQueue(label: "spelt.gigaam", qos: .userInitiated)
    private var recognizer: OpaquePointer?

    /// GigaAM is trained on short utterances; longer clips are cut at pauses.
    public static let maxChunkSeconds = 20.0

    public init() {}

    deinit {
        if let recognizer { SherpaOnnxDestroyOfflineRecognizer(recognizer) }
    }

    public func unload() {
        queue.sync {
            if let recognizer { SherpaOnnxDestroyOfflineRecognizer(recognizer) }
            recognizer = nil
        }
    }

    public func load(directory: URL, completion: @escaping @Sendable (Result<Void, Error>) -> Void) {
        queue.async {
            completion(Result { try self.loadNow(directory: directory) })
        }
    }

    /// On `queue`. Kept out of the closure above: Swift 6.3 crashed type-checking it inline.
    private func loadNow(directory: URL) throws {
        if let old = recognizer {
            SherpaOnnxDestroyOfflineRecognizer(old)
            recognizer = nil
        }
        // The config holds C strings; keep them alive until the recognizer is built.
        let paths: [String] = [
            directory.appendingPathComponent("encoder.int8.onnx").path,
            directory.appendingPathComponent("decoder.onnx").path,
            directory.appendingPathComponent("joiner.onnx").path,
            directory.appendingPathComponent("tokens.txt").path,
            "cpu", "nemo_transducer", "greedy_search",
        ]
        let strings: [UnsafeMutablePointer<CChar>] = paths.map { strdup($0)! }
        defer { strings.forEach { free($0) } }

        var config = SherpaOnnxOfflineRecognizerConfig()
        config.feat_config.sample_rate = 16_000
        config.model_config.transducer.encoder = UnsafePointer(strings[0])
        config.model_config.transducer.decoder = UnsafePointer(strings[1])
        config.model_config.transducer.joiner = UnsafePointer(strings[2])
        config.model_config.tokens = UnsafePointer(strings[3])
        config.model_config.provider = UnsafePointer(strings[4])
        config.model_config.model_type = UnsafePointer(strings[5])
        let threads = max(2, min(6, ProcessInfo.processInfo.activeProcessorCount - 2))
        config.model_config.num_threads = Int32(threads)
        config.decoding_method = UnsafePointer(strings[6])

        guard let created = SherpaOnnxCreateOfflineRecognizer(&config) else {
            throw TranscriberError.loadFailed(directory.path)
        }
        recognizer = created
        // Warm-up: the first run allocates ONNX Runtime buffers.
        _ = try? decode([Float](repeating: 0, count: 16_000))
    }

    public func transcribeSync(samples: [Float]) throws -> Transcription {
        try queue.sync {
            let started = Date()
            let parts = try SpeechChunker.split(samples, maxSeconds: Self.maxChunkSeconds).map { try decode(Array(samples[$0])).text }
            let text = parts.map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }.joined(separator: " ")
            let ms = Int(Date().timeIntervalSince(started) * 1000)
            return Transcription(text: text, language: "ru", engine: "gigaam", milliseconds: ms)
        }
    }

    /// The recognised tokens with their start times (seconds from the start of `samples`), for
    /// word timings. A token that begins a word starts with a space; punctuation is its own token.
    public func tokensSync(samples: [Float]) throws -> [TimedToken] {
        try queue.sync {
            var tokens: [TimedToken] = []
            for range in SpeechChunker.split(samples, maxSeconds: Self.maxChunkSeconds) {
                let offset = Double(range.lowerBound) / 16_000
                tokens += try decode(Array(samples[range])).tokens.map { TimedToken(text: $0.text, start: $0.start + offset) }
            }
            return tokens
        }
    }

    private func decode(_ input: [Float]) throws -> (text: String, tokens: [TimedToken]) {
        guard let recognizer else { throw TranscriberError.modelNotLoaded }
        // A short tail of silence keeps the last word from being cut.
        var samples = input
        samples.append(contentsOf: [Float](repeating: 0, count: 4_800))

        guard let stream = SherpaOnnxCreateOfflineStream(recognizer) else { throw TranscriberError.decodeFailed(-1) }
        defer { SherpaOnnxDestroyOfflineStream(stream) }
        samples.withUnsafeBufferPointer { buf in
            SherpaOnnxAcceptWaveformOffline(stream, 16_000, buf.baseAddress, Int32(buf.count))
        }
        SherpaOnnxDecodeOfflineStream(recognizer, stream)
        guard let result = SherpaOnnxGetOfflineStreamResult(stream) else { throw TranscriberError.decodeFailed(-2) }
        defer { SherpaOnnxDestroyOfflineRecognizerResult(result) }
        let r = result.pointee
        let text = r.text.map { String(cString: $0) } ?? ""
        var tokens: [TimedToken] = []
        if let names = r.tokens_arr {
            let count = Int(r.count)
            let seconds = Double(input.count) / 16_000
            for i in 0..<count {
                guard let name = names[i] else { continue }
                // Without timestamps, spread the tokens evenly: rough, but never out of order.
                let start = r.timestamps.map { Double($0[i]) } ?? seconds * Double(i) / Double(max(1, count))
                tokens.append(TimedToken(text: String(cString: name), start: min(start, seconds)))
            }
        }
        return (text, tokens)
    }
}

/// One recognised piece of a word, and when it starts.
public struct TimedToken: Sendable, Equatable {
    public let text: String
    public let start: Double

    public init(text: String, start: Double) {
        self.text = text
        self.start = start
    }
}

/// Cuts long recordings into chunks at the quietest moments.
public enum SpeechChunker {
    public static func split(_ samples: [Float], maxSeconds: Double, rate: Int = 16_000) -> [Range<Int>] {
        let maxLength = Int(maxSeconds * Double(rate))
        guard samples.count > maxLength else { return [0..<samples.count] }

        let window = rate / 10  // 100 ms
        var ranges: [Range<Int>] = []
        var start = 0
        while samples.count - start > maxLength {
            // Look for a pause in the second half of the allowed length.
            let searchFrom = start + maxLength / 2
            let searchTo = start + maxLength - window
            var bestCut = searchTo
            var bestEnergy = Float.greatestFiniteMagnitude
            var i = searchFrom
            while i <= searchTo {
                var energy: Float = 0
                for j in i..<(i + window) { energy += samples[j] * samples[j] }
                if energy < bestEnergy {
                    bestEnergy = energy
                    bestCut = i + window / 2
                }
                i += window / 2
            }
            ranges.append(start..<bestCut)
            start = bestCut
        }
        ranges.append(start..<samples.count)
        return ranges
    }
}
