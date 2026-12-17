import AppKit
import AVFoundation
import os

let log = Logger(subsystem: "app.spelt.desktop", category: "dictation")

/// The dictation state machine.
///
/// - Hold the key, speak, release: the text is inserted.
/// - Tap the key twice quickly: hands-free mode; the next press stops it.
/// - Esc cancels; pressing another key while holding cancels too (it was a shortcut).
final class DictationController {
    enum State: Equatable {
        case idle
        case recording(locked: Bool)
        case transcribing
    }

    /// Shorter presses count as taps, not as "hold to talk".
    private let tapThreshold: TimeInterval = 0.30
    /// How long to wait for the second tap of a double tap.
    private let doubleTapWindow: TimeInterval = 0.35
    /// Below this level in every 100 ms window the clip is treated as silence.
    private let silenceRMS: Float = 0.012

    private let recorder: AudioRecorder
    private let router: SpeechRouter
    private let pill: PillController
    private let settings: Settings
    private let isEngineReady: () -> Bool

    var onStateChange: ((State) -> Void)?
    private(set) var lastText: String?

    private(set) var state: State = .idle {
        didSet {
            guard state != oldValue else { return }
            log.notice("state \(String(describing: oldValue), privacy: .public) -> \(String(describing: self.state), privacy: .public)")
            onStateChange?(state)
        }
    }

    /// Timestamp of the last key-down event, in seconds since boot.
    private var pressedAt: TimeInterval = 0
    private var tapTimer: Timer?
    private var ignoreNextRelease = false
    private var generation = 0

    init(recorder: AudioRecorder, router: SpeechRouter, pill: PillController,
         settings: Settings, isEngineReady: @escaping () -> Bool) {
        self.recorder = recorder
        self.router = router
        self.pill = pill
        self.settings = settings
        self.isEngineReady = isEngineReady
        recorder.onLevel = { [weak pill] level in pill?.model.push(level: level) }
    }

    // MARK: - Key events

    func keyPressed(at time: TimeInterval) {
        log.notice("key down (tap pending: \(self.tapTimer != nil))")
        switch state {
        case .transcribing:
            return
        case .recording(locked: true):
            ignoreNextRelease = true
            finishRecording()
        case .recording(locked: false):
            // Second tap of a double tap: keep recording hands-free.
            guard tapTimer != nil else { return }
            tapTimer?.invalidate()
            tapTimer = nil
            ignoreNextRelease = true
            state = .recording(locked: true)
            pill.show(.recording(locked: true))
        case .idle:
            pressedAt = time
            startRecording()
        }
    }

    func keyReleased(at time: TimeInterval) {
        let held = time - pressedAt
        log.notice("key up after \(Int(held * 1000)) ms (ignored: \(self.ignoreNextRelease))")
        if ignoreNextRelease {
            ignoreNextRelease = false
            return
        }
        guard state == .recording(locked: false), tapTimer == nil else { return }
        if held >= tapThreshold {
            finishRecording()
        } else {
            // A short tap: wait to see whether a second one follows.
            tapTimer = Timer.scheduledTimer(withTimeInterval: doubleTapWindow, repeats: false) { [weak self] _ in
                self?.tapTimer = nil
                self?.cancel(silently: true)
            }
        }
    }

    /// Another key while holding: the user meant a shortcut such as ⌥←.
    func otherKeyPressed() {
        if state == .recording(locked: false) { cancel(silently: true) }
    }

    /// Returns true when Esc was used to cancel (so the event is swallowed).
    func escapePressed() -> Bool {
        switch state {
        case .idle:
            return false
        case .recording, .transcribing:
            cancel(silently: false)
            return true
        }
    }

    // MARK: - Flow

    private func startRecording() {
        guard AVCaptureDevice.authorizationStatus(for: .audio) == .authorized else {
            pill.flash("Нет доступа к микрофону")
            AVCaptureDevice.requestAccess(for: .audio) { _ in }
            return
        }
        guard isEngineReady() else {
            pill.flash("Модель ещё загружается…")
            return
        }
        do {
            try recorder.start(deviceUID: settings.inputDeviceUID)
        } catch {
            log.error("recorder start failed: \(error.localizedDescription, privacy: .public)")
            pill.flash(error.localizedDescription)
            return
        }
        generation += 1
        state = .recording(locked: false)
        pill.show(.recording(locked: false))
        play("Tink")
    }

    private func finishRecording() {
        tapTimer?.invalidate()
        tapTimer = nil
        let samples = recorder.stop()
        let seconds = Double(samples.count) / 16_000
        let peak = AudioMath.peakWindowRMS(samples)
        log.notice("clip \(seconds, format: .fixed(precision: 2)) s, peak rms \(peak, format: .fixed(precision: 4))")

        guard seconds >= 0.25 else {
            state = .idle
            pill.hide()
            return
        }
        guard peak >= silenceRMS else {
            state = .idle
            pill.flash("Ничего не слышно")
            return
        }

        play("Pop")
        state = .transcribing
        pill.show(.transcribing)

        let language = settings.language
        let current = generation
        router.transcribe(samples: samples, language: language, russianEngine: settings.russianEngine) { [weak self] result in
            DispatchQueue.main.async {
                guard let self, self.generation == current, self.state == .transcribing else { return }
                self.state = .idle
                switch result {
                case .success(let transcription):
                    log.notice("decoded in \(transcription.milliseconds) ms, lang \(transcription.language ?? "?", privacy: .public), engine \(transcription.engine, privacy: .public)")
                    let text = TextCleanup.clean(transcription.text)
                    let front = NSWorkspace.shared.frontmostApplication?.bundleIdentifier ?? "?"
                    log.notice("raw \(transcription.text.count) chars, clean \(text.count) chars, into \(front, privacy: .public)")
                    guard !text.isEmpty else {
                        self.pill.flash("Ничего не распознано")
                        return
                    }
                    self.pill.hide()
                    self.lastText = text
                    TextInserter.insert(TextCleanup.joined(text, after: TextInserter.characterBeforeCaret()))
                case .failure(let error):
                    log.error("decode failed: \(error.localizedDescription, privacy: .public)")
                    self.pill.flash(error.localizedDescription)
                }
            }
        }
    }

    private func cancel(silently: Bool) {
        log.notice("cancel (silently: \(silently))")
        tapTimer?.invalidate()
        tapTimer = nil
        generation += 1
        if recorder.isRecording { _ = recorder.stop() }
        state = .idle
        if silently { pill.hide() } else { pill.flash("Отменено", seconds: 1) }
    }

    private func play(_ name: String) {
        guard settings.soundsEnabled else { return }
        NSSound(named: NSSound.Name(name))?.play()
    }
}
