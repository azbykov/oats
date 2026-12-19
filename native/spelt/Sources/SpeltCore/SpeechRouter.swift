import Foundation

public enum TranscriberError: LocalizedError {
    case modelNotLoaded
    case loadFailed(String)
    case decodeFailed(Int32)

    public var errorDescription: String? {
        switch self {
        case .modelNotLoaded: return "Модель не загружена"
        case .loadFailed(let path): return "Не удалось загрузить модель: \(path)"
        case .decodeFailed(let code): return "Ошибка распознавания (код \(code))"
        }
    }
}

public struct Transcription: Sendable {
    public let text: String
    public let language: String?
    public let engine: String
    public let milliseconds: Int

    public init(text: String, language: String?, engine: String, milliseconds: Int) {
        self.text = text
        self.language = language
        self.engine = engine
        self.milliseconds = milliseconds
    }
}

/// Whatever runs Whisper for SpeechRouter. Spelt owns a WhisperTranscriber;
/// Oats hands its dictations to the pipeline that already transcribes meetings,
/// so the big model is loaded once. Blocks the caller.
public protocol WhisperDecoding: AnyObject {
    func transcribeSync(samples: [Float], language: DictationLanguage) throws -> Transcription
}

/// Picks the engine per dictation: GigaAM for Russian, Whisper for English.
/// In "auto" mode a small Whisper first decides which of the two languages it is.
public final class SpeechRouter {
    public let whisper: WhisperDecoding
    public let detector = WhisperTranscriber()
    public let gigaam: GigaAMTranscriber

    /// `gigaam`: Oats passes the instance its meetings use too, so the model is in memory once.
    public init(whisper: WhisperDecoding, gigaam: GigaAMTranscriber = GigaAMTranscriber()) {
        self.whisper = whisper
        self.gigaam = gigaam
    }

    private let queue = DispatchQueue(label: "spelt.router", qos: .userInitiated)

    /// The small model sometimes hears short Russian phrases as English, so
    /// English must win clearly: its share (see `englishShareSync`) above this.
    public static var englishThreshold: Float = 0.75

    /// Last detector output, for logs and the self test.
    public private(set) var lastEnglishShare: Float?

    public func transcribe(samples: [Float], language: DictationLanguage, russianEngine: RussianEngine,
                    completion: @escaping @Sendable (Result<Transcription, Error>) -> Void) {
        queue.async {
            completion(Result { try self.transcribeSync(samples: samples, language: language, russianEngine: russianEngine) })
        }
    }

    public func transcribeSync(samples: [Float], language: DictationLanguage, russianEngine: RussianEngine) throws -> Transcription {
        let started = Date()
        var resolved = language
        if language == .auto {
            let share = detector.englishShareSync(samples: samples)
            lastEnglishShare = share
            resolved = (share ?? 0) > Self.englishThreshold ? .en : .ru
        }
        let result: Transcription
        if resolved == .ru, russianEngine == .gigaam {
            result = try gigaam.transcribeSync(samples: samples)
        } else {
            result = try whisper.transcribeSync(samples: samples, language: resolved)
        }
        // Report the whole time, language detection included.
        let ms = Int(Date().timeIntervalSince(started) * 1000)
        return Transcription(text: result.text, language: result.language, engine: result.engine, milliseconds: ms)
    }

    public func unload() {
        (whisper as? WhisperTranscriber)?.unload()
        detector.unload()
        gigaam.unload()
    }
}
