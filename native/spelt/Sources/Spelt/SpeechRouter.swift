import Foundation

enum TranscriberError: LocalizedError {
    case modelNotLoaded
    case loadFailed(String)
    case decodeFailed(Int32)

    var errorDescription: String? {
        switch self {
        case .modelNotLoaded: return "Модель не загружена"
        case .loadFailed(let path): return "Не удалось загрузить модель: \(path)"
        case .decodeFailed(let code): return "Ошибка распознавания (код \(code))"
        }
    }
}

struct Transcription {
    let text: String
    let language: String?
    let engine: String
    let milliseconds: Int
}

/// Picks the engine per dictation: GigaAM for Russian, Whisper for English.
/// In "auto" mode a small Whisper first decides which of the two languages it is.
final class SpeechRouter {
    let whisper = WhisperTranscriber()
    let detector = WhisperTranscriber()
    let gigaam = GigaAMTranscriber()

    private let queue = DispatchQueue(label: "spelt.router", qos: .userInitiated)

    /// The small model sometimes hears short Russian phrases as English, so
    /// English must win clearly: its share (see `englishShareSync`) above this.
    static var englishThreshold: Float = 0.75

    /// Last detector output, for logs and the self test.
    private(set) var lastEnglishShare: Float?

    func transcribe(samples: [Float], language: DictationLanguage, russianEngine: RussianEngine,
                    completion: @escaping (Result<Transcription, Error>) -> Void) {
        queue.async {
            completion(Result { try self.transcribeSync(samples: samples, language: language, russianEngine: russianEngine) })
        }
    }

    func transcribeSync(samples: [Float], language: DictationLanguage, russianEngine: RussianEngine) throws -> Transcription {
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

    func unload() {
        whisper.unload()
        detector.unload()
        gigaam.unload()
    }
}
