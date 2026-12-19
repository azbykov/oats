import AppKit
import ApplicationServices
import Foundation

/// What is done to dictated text before it is typed, all on this Mac:
/// - the dictionary puts the user's spelling in place of what the model heard;
/// - a replacement types saved text when its phrase is said ("my email" → an address);
/// - a style per kind of app changes capital letters and punctuation, never words.
public struct TextRules: Sendable, Equatable, Decodable {
    public struct Term: Sendable, Equatable, Decodable {
        public var term: String
        /// How the model writes it, wrong; the term itself is matched too, in any case.
        public var heardAs: [String]

        public init(term: String, heardAs: [String] = []) {
            self.term = term
            self.heardAs = heardAs
        }
    }

    public struct Replacement: Sendable, Equatable, Decodable {
        public var say: String
        public var text: String

        public init(say: String, text: String) {
            self.say = say
            self.text = text
        }
    }

    public var dictionary: [Term]
    public var replacements: [Replacement]
    /// By AppCategory raw value; a category not here keeps the text as recognised.
    public var styles: [String: TextStyle]

    public init(dictionary: [Term] = [], replacements: [Replacement] = [], styles: [String: TextStyle] = [:]) {
        self.dictionary = dictionary
        self.replacements = replacements
        self.styles = styles
    }

    private enum Keys: String, CodingKey { case dictionary, replacements, styles }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: Keys.self)
        dictionary = try c.decodeIfPresent([Term].self, forKey: .dictionary) ?? []
        replacements = try c.decodeIfPresent([Replacement].self, forKey: .replacements) ?? []
        let raw = try c.decodeIfPresent([String: String].self, forKey: .styles) ?? [:]
        styles = raw.compactMapValues(TextStyle.init(rawValue:))
    }

    public func apply(_ text: String, category: AppCategory) -> String {
        var out = text
        for term in dictionary where !term.term.isEmpty {
            out = Self.replacing(term.heardAs + [term.term], in: out, with: term.term)
        }
        for r in replacements where !r.say.isEmpty {
            // The whole dictation is the phrase: type the saved text as it is, no full stop, no style.
            if Self.isWhole(r.say, out) { return r.text }
            out = Self.replacing([r.say], in: out, with: r.text)
        }
        if let style = styles[category.rawValue] { out = style.apply(out) }
        return out
    }

    // MARK: Matching

    /// A phrase as a pattern: any case, words apart by spaces or commas, е and ё alike, whole words only.
    static func body(_ phrase: String) -> String? {
        let words = phrase.split(whereSeparator: { $0.isWhitespace || $0 == "," })
        guard !words.isEmpty else { return nil }
        return words.map { word in
            NSRegularExpression.escapedPattern(for: String(word))
                .replacingOccurrences(of: "ё", with: "е")
                .replacingOccurrences(of: "Ё", with: "е")
                .replacingOccurrences(of: "е", with: "[её]")
                .replacingOccurrences(of: "Е", with: "[её]")
        }.joined(separator: #"[\s,]+"#)
    }

    static func replacing(_ phrases: [String], in text: String, with replacement: String) -> String {
        var out = text
        let template = NSRegularExpression.escapedTemplate(for: replacement)
        for phrase in phrases {
            guard let body = body(phrase),
                  let re = try? NSRegularExpression(pattern: #"(?<![\p{L}\p{N}])"# + body + #"(?![\p{L}\p{N}])"#,
                                                    options: [.caseInsensitive]) else { continue }
            out = re.stringByReplacingMatches(in: out, range: NSRange(out.startIndex..., in: out), withTemplate: template)
        }
        return out
    }

    static func isWhole(_ phrase: String, _ text: String) -> Bool {
        guard let body = body(phrase),
              let re = try? NSRegularExpression(pattern: #"^\s*"# + body + #"[\s.,!?…]*$"#, options: [.caseInsensitive])
        else { return false }
        return re.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil
    }
}

/// Granola's four styles. They only move capital letters and punctuation, so rules do it, no model.
public enum TextStyle: String, Sendable, Equatable, Decodable {
    /// Capital letters and full punctuation: the text as recognised.
    case formal
    /// Capital letters, sentences run on with commas, no full stop at the end.
    case casual
    /// All lowercase, no full stops.
    case veryCasual = "very_casual"
    /// Exclamation marks in place of full stops.
    case excited

    public func apply(_ text: String) -> String {
        switch self {
        case .formal: return text
        case .casual: return Self.dropFinalStop(Self.runOn(text))
        case .veryCasual: return Self.dropFinalStop(Self.runOn(text)).lowercased()
        case .excited:
            return text.replacingOccurrences(of: #"(?<!\.)\.(?![.\p{N}])"#, with: "!", options: .regularExpression)
        }
    }

    private static let pronounI: Set<String> = ["I", "I'm", "I’m", "I've", "I’ve", "I'll", "I’ll", "I'd", "I’d"]

    /// "late. Save me" → "late, save me": a full stop between sentences becomes a comma, and the next
    /// word loses its capital unless it is "I" or an abbreviation.
    static func runOn(_ text: String) -> String {
        guard let re = try? NSRegularExpression(pattern: #"(?<!\.)\.(\s+)(\p{L}[\p{L}'’]*)"#) else { return text }
        let ns = text as NSString
        var out = text
        for m in re.matches(in: text, range: NSRange(location: 0, length: ns.length)).reversed() {
            let space = ns.substring(with: m.range(at: 1))
            var word = ns.substring(with: m.range(at: 2))
            let rest = word.dropFirst()
            if !pronounI.contains(word), rest == rest.lowercased() {
                word = word.prefix(1).lowercased() + rest
            }
            out = (out as NSString).replacingCharacters(in: m.range, with: "," + space + word)
        }
        return out
    }

    static func dropFinalStop(_ text: String) -> String {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        guard trimmed.hasSuffix("."), !trimmed.hasSuffix("..") else { return trimmed }
        return String(trimmed.dropLast())
    }
}

/// The kinds of app a style is chosen for, as in Granola.
public enum AppCategory: String, Sendable, CaseIterable {
    case email, work, personal, ai, other

    private static let apps: [String: AppCategory] = [
        // Email
        "com.apple.mail": .email, "com.microsoft.Outlook": .email, "com.readdle.SparkDesktop": .email,
        "com.readdle.smartemail-Mac": .email, "com.superhuman.electron": .email, "com.mimestream.Mimestream": .email,
        "it.bloop.airmail2": .email, "io.canarymail.mac": .email, "com.freron.MailMate": .email,
        // Messengers for work
        "com.tinyspeck.slackmacgap": .work, "com.microsoft.teams2": .work, "com.microsoft.teams": .work,
        "com.hnc.Discord": .work, "com.mattermost.desktop": .work, "ru.yandex.messenger": .work,
        // Personal messengers
        "com.apple.MobileSMS": .personal, "net.whatsapp.WhatsApp": .personal, "desktop.WhatsApp": .personal,
        "ru.keepcoder.Telegram": .personal, "org.telegram.desktop": .personal, "com.facebook.archon": .personal,
        "org.whispersystems.signal-desktop": .personal, "com.viber.osx": .personal,
        // AI chats
        "com.anthropic.claudefordesktop": .ai, "com.openai.chat": .ai, "app.oats.desktop": .ai, "app.rye.desktop": .ai,
        "ai.perplexity.mac": .ai,
    ]

    private static let browsers: Set<String> = [
        "com.apple.Safari", "com.google.Chrome", "com.google.Chrome.canary", "company.thebrowser.Browser",
        "org.mozilla.firefox", "com.microsoft.edgemac", "com.brave.Browser", "com.operasoftware.Opera",
        "ru.yandex.desktop.yandex-browser", "app.zen-browser.zen", "com.vivaldi.Vivaldi",
    ]

    /// Sites by a word in the window title, which browsers end with the site's name.
    private static let sites: [(String, AppCategory)] = [
        ("Gmail", .email), ("Outlook", .email), ("Yahoo Mail", .email), ("Почта", .email), ("Proton Mail", .email),
        ("Slack", .work), ("Microsoft Teams", .work), ("Discord", .work),
        ("WhatsApp", .personal), ("Telegram", .personal), ("Messenger", .personal),
        ("ChatGPT", .ai), ("Claude", .ai), ("Gemini", .ai), ("Perplexity", .ai), ("DeepSeek", .ai),
    ]

    static func isBrowser(_ bundleID: String?) -> Bool { bundleID.map(browsers.contains) ?? false }

    public static func of(bundleID: String?, windowTitle: String?) -> AppCategory {
        if let bundleID, let found = apps[bundleID] { return found }
        guard isBrowser(bundleID), let title = windowTitle else { return .other }
        for (word, category) in sites where title.range(of: #"\b"# + word + #"\b"#, options: .regularExpression) != nil {
            return category
        }
        return .other
    }
}

/// The app the text goes into. The window title is only read for browsers, to tell the site, and isn't kept.
public struct FrontApp: Sendable, Equatable {
    public let name: String?
    public let bundleID: String?
    public let category: AppCategory
    /// The cursor is in a password field: what is typed there is never kept or passed on.
    public let secure: Bool

    public init(name: String?, bundleID: String?, category: AppCategory, secure: Bool = false) {
        self.name = name
        self.bundleID = bundleID
        self.category = category
        self.secure = secure
    }

    public static func current() -> FrontApp {
        let app = NSWorkspace.shared.frontmostApplication
        let id = app?.bundleIdentifier
        let title = AppCategory.isBrowser(id) ? app.flatMap { windowTitle(pid: $0.processIdentifier) } : nil
        return FrontApp(name: app?.localizedName, bundleID: id, category: AppCategory.of(bundleID: id, windowTitle: title),
                        secure: focusedFieldIsSecure(pid: app?.processIdentifier))
    }

    /// The cursor is in a password field. Two signs, either is enough:
    /// - the app holds secure input: password fields turn it on, in AppKit, Safari and Chrome
    ///   alike. Only the front app's own counts, because Terminal's Secure Keyboard Entry keeps
    ///   it on for Terminal everywhere;
    /// - the focused element is an AXSecureTextField, as its role (AppKit) or subrole (web
    ///   pages), for fields that don't turn secure input on. Chrome only shows web pages to
    ///   Accessibility for screen readers, so there the first sign does the work.
    static func focusedFieldIsSecure(pid: pid_t?) -> Bool {
        if let pid, secureInputHolder() == pid { return true }
        return focusedElementIsSecure(pid: pid)
    }

    /// The process that has secure input on, if any.
    static func secureInputHolder() -> pid_t? {
        guard let session = CGSessionCopyCurrentDictionary() as? [String: Any],
              let pid = session["kCGSSessionSecureInputPID"] as? Int else { return nil }
        return pid_t(pid)
    }

    /// The app is asked, not the system-wide element: Safari doesn't answer the latter for web
    /// content.
    static func focusedElementIsSecure(pid: pid_t?) -> Bool {
        let root = pid.map(AXUIElementCreateApplication) ?? AXUIElementCreateSystemWide()
        AXUIElementSetMessagingTimeout(root, 0.25)
        var focused: CFTypeRef?
        guard AXUIElementCopyAttributeValue(root, kAXFocusedUIElementAttribute as CFString, &focused) == .success,
              let focused, CFGetTypeID(focused) == AXUIElementGetTypeID() else { return false }
        let element = focused as! AXUIElement
        for attribute in [kAXRoleAttribute, kAXSubroleAttribute] {
            var value: CFTypeRef?
            if AXUIElementCopyAttributeValue(element, attribute as CFString, &value) == .success,
               value as? String == kAXSecureTextFieldSubrole {
                return true
            }
        }
        return false
    }

    private static func windowTitle(pid: pid_t) -> String? {
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 0.25)
        var window: CFTypeRef?
        guard AXUIElementCopyAttributeValue(app, kAXFocusedWindowAttribute as CFString, &window) == .success,
              let window, CFGetTypeID(window) == AXUIElementGetTypeID() else { return nil }
        var title: CFTypeRef?
        guard AXUIElementCopyAttributeValue(window as! AXUIElement, kAXTitleAttribute as CFString, &title) == .success else {
            return nil
        }
        return title as? String
    }
}

/// One dictation that was typed: what Oats keeps in its history, unless it went into a password field.
public struct Dictated: Sendable {
    public let text: String
    public let transcription: Transcription
    public let app: FrontApp
    public let audioSeconds: Double
}
