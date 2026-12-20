import Foundation

/// Post-processing of raw Whisper output.
public enum TextCleanup {
    /// Phrases Whisper is known to invent on silence or noise (it learned them
    /// from subtitle credits). If the whole result is one of these, drop it.
    private static let hallucinations: [String] = [
        "продолжение следует",
        "спасибо за просмотр",
        "спасибо за внимание",
        "субтитры сделал dimatorzok",
        "субтитры создавал dimatorzok",
        "субтитры делал dimatorzok",
        "редактор субтитров а.синецкая корректор а.кулакова",
        "подписывайтесь на канал",
        "thank you for watching",
        "thanks for watching",
        "you",
    ]

    /// Credits that sometimes get appended to real text.
    private static let trailingJunk: [String] = [
        "Субтитры сделал DimaTorzok",
        "Субтитры создавал DimaTorzok",
        "Редактор субтитров А.Синецкая Корректор А.Кулакова",
        "Продолжение следует...",
    ]

    public static func clean(_ raw: String) -> String {
        var text = raw
        // Non-speech annotations: [музыка], [BLANK_AUDIO], (music), *laughs*.
        text = text.replacingOccurrences(of: #"\[[^\]]*\]"#, with: " ", options: .regularExpression)
        text = text.replacingOccurrences(of: #"\((?:музыка|music|смех|laughs?|applause|аплодисменты)\)"#,
                                         with: " ", options: [.regularExpression, .caseInsensitive])
        text = text.replacingOccurrences(of: #"\*[^*]{1,40}\*"#, with: " ", options: .regularExpression)
        for junk in trailingJunk {
            text = text.replacingOccurrences(of: junk, with: " ", options: .caseInsensitive)
        }
        text = text.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        text = text.trimmingCharacters(in: .whitespacesAndNewlines)

        if isHallucination(text) { return "" }
        return text
    }

    public static func isHallucination(_ text: String) -> Bool {
        let normalized = text.lowercased()
            .trimmingCharacters(in: CharacterSet.punctuationCharacters.union(.whitespaces))
            .replacingOccurrences(of: #"[.!?…]+$"#, with: "", options: .regularExpression)
        return normalized.isEmpty || hallucinations.contains(normalized)
    }

    /// Adds a leading space when the cursor sits right after a word, so
    /// consecutive dictations don't glue together.
    public static func joined(_ text: String, after previous: Character?) -> String {
        guard let previous, !text.isEmpty else { return text }
        if previous.isWhitespace || "([{«\"'“/-".contains(previous) { return text }
        if let first = text.first, ".,!?;:)]}»…".contains(first) { return text }
        return " " + text
    }
}
