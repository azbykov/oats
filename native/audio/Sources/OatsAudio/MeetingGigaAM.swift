import Foundation
import SpeltCore

// Russian meetings through GigaAM v3, the model Russian dictation already uses.
//
// On a Russian webinar GigaAM made half of Whisper turbo's word errors and invented nothing
// over silence (docs/asr-ru.md), so a meeting whose language is "ru" goes to it when the app
// asks for it (control frame `russianEngine: "gigaam"`). Whisper stays loaded: it serves
// English dictation, and the meeting falls back to it while GigaAM loads.
//
// GigaAM runs on the CPU and Whisper on the Neural Engine, so they barely slow each other.
// The text comes with punctuation and digits; words get their times from the token
// timestamps sherpa-onnx returns. Hesitations ("э-э", "м-м") are dropped, as Whisper does.
//
// Keep the word and filler rules in step with sidecar/gigaam-words.ts (Windows).

/// One GigaAM for dictation and meetings, loaded while either needs it: 225 MB, so not twice.
final class SharedGigaAM: @unchecked Sendable {
    enum User: Hashable { case dictation, meeting }

    let model = GigaAMTranscriber()
    private let lock = NSLock()
    private var users: Set<User> = []
    private var loaded = false
    private var loading = false
    private var waiters: [@Sendable (Result<Void, Error>) -> Void] = []
    /// Bumped when the last user leaves, so a load that finishes after that doesn't count.
    private var generation = 0

    var isLoaded: Bool { lock.withLock { loaded } }

    /// Loads the model for `user` if it isn't loaded yet; `completion` runs on a background queue.
    func need(_ user: User, directory: URL, completion: @escaping @Sendable (Result<Void, Error>) -> Void = { _ in }) {
        lock.lock()
        users.insert(user)
        if loaded {
            lock.unlock()
            completion(.success(()))
            return
        }
        waiters.append(completion)
        guard !loading else {
            lock.unlock()
            return
        }
        loading = true
        let current = generation
        lock.unlock()
        model.load(directory: directory) { [weak self] result in
            guard let self else { return }
            self.lock.lock()
            guard self.generation == current else {
                self.lock.unlock()
                return
            }
            self.loading = false
            if case .success = result { self.loaded = true }
            let waiters = self.waiters
            self.waiters = []
            self.lock.unlock()
            waiters.forEach { $0(result) }
        }
    }

    /// `user` is done with it; the model is unloaded when nobody needs it.
    func release(_ user: User) {
        lock.lock()
        users.remove(user)
        guard users.isEmpty, loaded || loading else {
            lock.unlock()
            return
        }
        generation += 1
        loaded = false
        loading = false
        let waiters = self.waiters
        self.waiters = []
        lock.unlock()
        waiters.forEach { $0(.failure(CancellationError())) }
        model.unload()
    }
}

struct TimedWord: Equatable {
    var text: String
    var start: Double
    var end: Double
}

enum GigaAMWords {
    /// Hesitations to drop. "Угу" and "ага" stay: they mean "yes".
    static let fillers: Set<String> = [
        "э", "ээ", "эээ", "ээээ", "э-э", "э-э-э", "эм", "эмм", "м", "мм", "ммм", "мммм", "м-м", "м-м-м",
        "хм", "хмм", "гм", "а-а", "а-а-а",
    ]

    /// Joins tokens into words: a token starting with a space begins a word, anything else
    /// (the rest of the word, punctuation) is glued to the word before. A word ends where the
    /// next one starts; the last one shortly after its last token, within `end` (seconds).
    static func words(_ tokens: [TimedToken], end: Double) -> [TimedWord] {
        var words: [TimedWord] = []
        var lastTokenStart = 0.0
        for token in tokens where !token.text.isEmpty {
            lastTokenStart = token.start
            if token.text.first == " " || words.isEmpty {
                words.append(TimedWord(text: token.text.trimmingCharacters(in: .whitespaces), start: token.start, end: token.start))
            } else {
                words[words.count - 1].text += token.text
            }
        }
        words.removeAll { $0.text.isEmpty }
        for i in words.indices {
            words[i].end = i + 1 < words.count ? words[i + 1].start : min(end, max(words[i].start, lastTokenStart) + 0.4)
        }
        return words
    }

    static func normalized(_ word: String) -> String {
        word.lowercased().replacingOccurrences(of: "ё", with: "е")
            .trimmingCharacters(in: CharacterSet.punctuationCharacters.subtracting(CharacterSet(charactersIn: "-")))
            .trimmingCharacters(in: CharacterSet(charactersIn: "-"))
    }

    /// Drops hesitations and keeps the sentence right: "Дальше, э-э, имущество" → "Дальше, имущество";
    /// "Э-э, есть" → "Есть"; "указывает, э-э." → "указывает.".
    static func dropFillers(_ words: [TimedWord]) -> [TimedWord] {
        var out: [TimedWord] = []
        var capitalizeNext = false
        for var word in words {
            if fillers.contains(normalized(word.text)) {
                let sentenceStart = out.last.map { endsSentence($0.text) } ?? true
                if let last = word.text.last, ".?!…".contains(last), !out.isEmpty {
                    // The filler ended the sentence: its full stop goes to the word before.
                    var previous = out[out.count - 1].text
                    while let p = previous.last, ",;:".contains(p) { previous.removeLast() }
                    if let p = previous.last, !".?!…".contains(p) { previous.append(last) }
                    out[out.count - 1].text = previous
                } else if sentenceStart, word.text.first?.isUppercase == true {
                    capitalizeNext = true
                }
                continue
            }
            if capitalizeNext {
                word.text = word.text.prefix(1).uppercased() + word.text.dropFirst()
                capitalizeNext = false
            }
            out.append(word)
        }
        return out
    }

    /// Lines for a recording transcribed in one go: a line ends with a sentence, at a pause over
    /// a second, or after 15 s.
    static func lines(_ words: [TimedWord]) -> [[TimedWord]] {
        var out: [[TimedWord]] = []
        var line: [TimedWord] = []
        for word in words {
            if let previous = line.last, word.start - previous.end > 1 || word.end - line[0].start > 15 {
                out.append(line)
                line = []
            }
            line.append(word)
            if endsSentence(word.text) {
                out.append(line)
                line = []
            }
        }
        if !line.isEmpty { out.append(line) }
        return out
    }

    private static func endsSentence(_ text: String) -> Bool {
        guard let last = text.last else { return true }
        return ".?!…".contains(last)
    }
}

/// A meeting utterance through GigaAM: the text and, when asked, its words in ms from the session start.
func transcribeWithGigaAM(_ model: GigaAMTranscriber, _ u: Utterance, words wantWords: Bool) -> (text: String?, words: [[String: Any]]?) {
    guard let tokens = try? model.tokensSync(samples: u.audio) else { return (nil, nil) }
    let seconds = Double(u.audio.count) / Double(sampleRate)
    let list = GigaAMWords.dropFillers(GigaAMWords.words(tokens, end: seconds))
    let text = list.map(\.text).joined(separator: " ")
    guard text.rangeOfCharacter(from: .letters) != nil else { return (nil, nil) }
    guard wantWords else { return (text, nil) }
    let offsetMs = u.startSample * 1000 / sampleRate
    let timed: [[String: Any]] = list.map {
        ["w": $0.text, "s": offsetMs + Int($0.start * 1000), "e": offsetMs + Int($0.end * 1000)]
    }
    return (text, timed)
}
