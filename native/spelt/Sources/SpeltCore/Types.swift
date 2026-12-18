import CoreGraphics
import Foundation
import os

// SpeltCore: the dictation engine shared by Spelt.app and Oats (oats-audio).
// Keys, recording, recognition and insertion live here; each app brings its
// own interface (DictationUI) and settings store (DictationSettings).

let log = Logger(subsystem: "app.spelt.desktop", category: "dictation")

public enum DictationLanguage: String, CaseIterable, Sendable {
    case auto, ru, en

    public var title: String {
        switch self {
        case .auto: return "Автоопределение"
        case .ru: return "Русский"
        case .en: return "English"
        }
    }
}

/// Which model recognises Russian.
public enum RussianEngine: String, CaseIterable, Sendable {
    case gigaam, whisper

    public var title: String {
        switch self {
        case .gigaam: return "GigaAM v3 (быстрее)"
        case .whisper: return "Whisper"
        }
    }
}

/// The modifier key that is held to dictate.
public enum HoldKey: String, CaseIterable, Sendable {
    case rightOption, rightCommand, fn

    public var title: String {
        switch self {
        case .rightOption: return "Правый ⌥ Option"
        case .rightCommand: return "Правый ⌘ Command"
        case .fn: return "Fn / 🌐"
        }
    }

    public var shortTitle: String {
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

/// What the user sees while dictating: Spelt draws its own pill, Oats gets
/// these as events and draws its pill in Electron. Called on the main thread.
public protocol DictationUI: AnyObject {
    func showRecording(locked: Bool)
    func showTranscribing()
    func hide()
    /// A short message that disappears by itself.
    func flash(_ text: String, seconds: Double)
    /// Microphone loudness 0...1, ~40 times a second while recording.
    func level(_ value: Float)
}

/// The settings DictationController reads at the start of each dictation.
public protocol DictationSettings: AnyObject {
    var language: DictationLanguage { get }
    var russianEngine: RussianEngine { get }
    /// nil means the system default input.
    var inputDeviceUID: String? { get }
    var soundsEnabled: Bool { get }
    /// Dictionary, replacements and styles (TextRules.swift).
    var rules: TextRules { get }
}

extension DictationSettings {
    public var rules: TextRules { TextRules() }
}

extension DictationUI {
    func flash(_ text: String) { flash(text, seconds: 2.2) }
}
