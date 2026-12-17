import CoreGraphics
import Foundation

enum DictationLanguage: String, CaseIterable {
    case auto, ru, en

    var title: String {
        switch self {
        case .auto: return "Автоопределение"
        case .ru: return "Русский"
        case .en: return "English"
        }
    }
}

/// Which model recognises Russian.
enum RussianEngine: String, CaseIterable {
    case gigaam, whisper

    var title: String {
        switch self {
        case .gigaam: return "GigaAM v3 (быстрее)"
        case .whisper: return "Whisper"
        }
    }
}

/// The modifier key that is held to dictate.
enum HoldKey: String, CaseIterable {
    case rightOption, rightCommand, fn

    var title: String {
        switch self {
        case .rightOption: return "Правый ⌥ Option"
        case .rightCommand: return "Правый ⌘ Command"
        case .fn: return "Fn / 🌐"
        }
    }

    var shortTitle: String {
        switch self {
        case .rightOption: return "правый ⌥"
        case .rightCommand: return "правый ⌘"
        case .fn: return "Fn"
        }
    }

    var keyCode: Int64 {
        switch self {
        case .rightOption: return 61
        case .rightCommand: return 54
        case .fn: return 63
        }
    }

    /// Device-dependent bits tell the right modifier from the left one.
    func isDown(_ flags: CGEventFlags) -> Bool {
        switch self {
        case .rightOption: return flags.rawValue & 0x40 != 0   // NX_DEVICERALTKEYMASK
        case .rightCommand: return flags.rawValue & 0x10 != 0  // NX_DEVICERCMDKEYMASK
        case .fn: return flags.contains(.maskSecondaryFn)
        }
    }
}

final class Settings {
    static let shared = Settings()
    private let defaults = UserDefaults.standard

    /// Spelt used to be SayMyName (bundle id local.saymyname.app). On the first
    /// launch under the new id, carry its settings over once.
    private init() {
        guard !defaults.bool(forKey: "migratedFromSayMyName") else { return }
        for (key, value) in defaults.persistentDomain(forName: "local.saymyname.app") ?? [:]
        where defaults.object(forKey: key) == nil {
            defaults.set(value, forKey: key)
        }
        defaults.set(true, forKey: "migratedFromSayMyName")
    }

    var language: DictationLanguage {
        get { DictationLanguage(rawValue: defaults.string(forKey: "language") ?? "") ?? .auto }
        set { defaults.set(newValue.rawValue, forKey: "language") }
    }

    var russianEngine: RussianEngine {
        get { RussianEngine(rawValue: defaults.string(forKey: "russianEngine") ?? "") ?? .gigaam }
        set { defaults.set(newValue.rawValue, forKey: "russianEngine") }
    }

    var holdKey: HoldKey {
        get { HoldKey(rawValue: defaults.string(forKey: "holdKey") ?? "") ?? .rightOption }
        set { defaults.set(newValue.rawValue, forKey: "holdKey") }
    }

    /// nil means the system default input.
    var inputDeviceUID: String? {
        get { defaults.string(forKey: "inputDeviceUID") }
        set { defaults.set(newValue, forKey: "inputDeviceUID") }
    }

    var soundsEnabled: Bool {
        get { defaults.object(forKey: "soundsEnabled") as? Bool ?? true }
        set { defaults.set(newValue, forKey: "soundsEnabled") }
    }
}
