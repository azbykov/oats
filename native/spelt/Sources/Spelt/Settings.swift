import Foundation
import SpeltCore

final class Settings: DictationSettings {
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
