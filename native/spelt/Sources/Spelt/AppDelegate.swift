import AppKit
import AVFoundation
import ApplicationServices
import ServiceManagement
import SpeltCore
import os

let log = Logger(subsystem: "app.spelt.desktop", category: "app")

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    enum EngineState: Equatable {
        case downloading(Double)
        case loading
        case ready
        case failed(String)
    }

    private let settings = Settings.shared
    private let models = ModelManager()
    private let whisper = WhisperTranscriber()
    private lazy var router = SpeechRouter(whisper: whisper)
    private let recorder = AudioRecorder()
    private let pill = PillController()
    private lazy var keys = HoldKeyMonitor(holdKey: settings.holdKey)
    private var controller: DictationController!

    private var statusItem: NSStatusItem!
    private let menu = NSMenu()
    private var permissionTimer: Timer?

    private var engineState: EngineState = .loading {
        didSet { updateIcon() }
    }

    // MARK: - Launch

    func applicationDidFinishLaunching(_ notification: Notification) {
        controller = DictationController(
            recorder: recorder, router: router, ui: pill, settings: settings,
            isEngineReady: { [weak self] in self?.engineState == .ready })
        controller.onStateChange = { [weak self] _ in self?.updateIcon() }

        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        menu.delegate = self
        statusItem.menu = menu
        updateIcon()

        keys.onPress = { [weak self] time in self?.controller.keyPressed(at: time) }
        keys.onRelease = { [weak self] time in self?.controller.keyReleased(at: time) }
        keys.onOtherKey = { [weak self] in self?.controller.otherKeyPressed() }
        keys.onEscape = { [weak self] in self?.controller.escapePressed() ?? false }

        if AVCaptureDevice.authorizationStatus(for: .audio) == .notDetermined {
            AVCaptureDevice.requestAccess(for: .audio) { _ in }
        }
        startKeyMonitor(prompt: true)
        prepareModel()
    }

    /// The event tap needs Accessibility. Ask once, then keep retrying quietly
    /// until the user flips the switch in System Settings.
    private func startKeyMonitor(prompt: Bool) {
        let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: prompt] as CFDictionary
        let trusted = AXIsProcessTrustedWithOptions(options)
        let started = trusted && keys.start()
        log.notice("accessibility trusted: \(trusted), event tap: \(started)")
        if started {
            permissionTimer?.invalidate()
            permissionTimer = nil
            return
        }
        guard permissionTimer == nil else { return }
        var lastTrusted = trusted
        permissionTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
            guard let self else { return }
            let trusted = AXIsProcessTrusted()
            if trusted != lastTrusted {
                log.notice("accessibility trusted changed: \(trusted)")
                lastTrusted = trusted
            }
            guard trusted else { return }
            if self.keys.start() {
                self.permissionTimer?.invalidate()
                self.permissionTimer = nil
                log.notice("event tap started after permission")
                self.pill.flash("Готово: удерживайте \(self.settings.holdKey.shortTitle) и говорите", seconds: 3)
            } else {
                log.error("accessibility granted but the event tap could not be created")
            }
        }
    }

    /// All models stay loaded: Whisper large-v3 turbo (~630 MB) for English,
    /// Whisper base (~145 MB) to tell the language, GigaAM (~230 MB) for
    /// Russian. They live in the folder shared with Oats; whatever is missing
    /// is fetched, GigaAM first, then the Whisper models one by one.
    private func prepareModel() {
        models.migrateLegacy()
        let root = models.root
        let needGigaAM = !Models.all.allSatisfy(models.isPresent)
        let whispers = WhisperModel.all.filter { !$0.isPresent(root: root) }
        guard needGigaAM || !whispers.isEmpty else {
            loadModels()
            return
        }
        // Overall progress, weighted by approximate size in MB.
        func weight(_ model: WhisperModel) -> Double { model.variant == WhisperModel.base.variant ? 145 : 632 }
        let total = (needGigaAM ? 232 : 0) + whispers.reduce(0) { $0 + weight($1) }
        engineState = .downloading(0)
        // The app delegate lives as long as the app, so these hold it strongly.
        let downloadWhispers: () -> Void = {
            Task { @MainActor in
                var done: Double = needGigaAM ? 232 : 0
                do {
                    for model in whispers {
                        let start = done, size = weight(model)
                        try await model.download(root: root) { fraction in
                            Task { @MainActor in
                                // A late report must not undo "loading" once downloads are over.
                                guard case .downloading = self.engineState else { return }
                                self.engineState = .downloading((start + size * fraction) / total)
                            }
                        }
                        done += size
                    }
                    self.loadModels()
                } catch {
                    self.engineState = .failed("Не удалось скачать Whisper: \(error.localizedDescription)")
                }
            }
        }
        guard needGigaAM else {
            downloadWhispers()
            return
        }
        models.download(Models.all, progress: { [weak self] progress in
            self?.engineState = .downloading(232 * progress / total)
        }, completion: { [weak self] result in
            switch result {
            case .success: downloadWhispers()
            case .failure(let error): self?.engineState = .failed("Не удалось скачать модель: \(error.localizedDescription)")
            }
        })
    }

    private func loadModels() {
        engineState = .loading
        let started = Date()
        let group = DispatchGroup()
        let failure = FailureBox()
        let record: @Sendable (Result<Void, Error>) -> Void = { result in
            if case .failure(let error) = result { failure.set(error) }
            group.leave()
        }
        group.enter()
        whisper.load(.turbo, root: models.root, completion: record)
        group.enter()
        router.detector.load(.base, root: models.root, completion: record)
        group.enter()
        router.gigaam.load(directory: models.directory(Models.gigaam), completion: record)
        group.notify(queue: .main) { [weak self] in
            if let failure = failure.error {
                self?.engineState = .failed(failure.localizedDescription)
            } else {
                log.notice("models ready in \(Int(Date().timeIntervalSince(started) * 1000)) ms")
                self?.engineState = .ready
            }
        }
    }

    func applicationWillTerminate(_ notification: Notification) {
        router.unload()
    }

    // MARK: - Status item

    private func updateIcon() {
        guard let button = statusItem?.button else { return }
        let symbol: String
        switch (controller?.state, engineState) {
        case (.recording?, _): symbol = "mic.fill"
        case (.transcribing?, _): symbol = "waveform"
        case (_, .ready): symbol = "mic"
        case (_, .failed): symbol = "mic.slash"
        default: symbol = "arrow.down.circle"
        }
        button.image = NSImage(systemSymbolName: symbol, accessibilityDescription: "Spelt")
        button.image?.isTemplate = true
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()

        menu.addItem(disabled(statusLine))
        if !AXIsProcessTrusted() {
            menu.addItem(item("Дать доступ к Универсальному доступу…", #selector(openAccessibilitySettings)))
        }
        if AVCaptureDevice.authorizationStatus(for: .audio) == .denied {
            menu.addItem(item("Дать доступ к микрофону…", #selector(openMicrophoneSettings)))
        }
        if case .failed = engineState {
            menu.addItem(item("Повторить загрузку модели", #selector(retryModel)))
        }
        menu.addItem(.separator())

        let languages = NSMenu()
        for language in DictationLanguage.allCases {
            let entry = item(language.title, #selector(chooseLanguage(_:)))
            entry.representedObject = language.rawValue
            entry.state = settings.language == language ? .on : .off
            languages.addItem(entry)
        }
        menu.addItem(submenu("Язык", languages))

        let engines = NSMenu()
        for engine in RussianEngine.allCases {
            let entry = item(engine.title, #selector(chooseRussianEngine(_:)))
            entry.representedObject = engine.rawValue
            entry.state = settings.russianEngine == engine ? .on : .off
            engines.addItem(entry)
        }
        menu.addItem(submenu("Движок для русского", engines))

        let holdKeys = NSMenu()
        for key in HoldKey.allCases {
            let entry = item(key.title, #selector(chooseHoldKey(_:)))
            entry.representedObject = key.rawValue
            entry.state = settings.holdKey == key ? .on : .off
            holdKeys.addItem(entry)
        }
        menu.addItem(submenu("Клавиша", holdKeys))

        let mics = NSMenu()
        let systemDefault = item("Как в системе", #selector(chooseMicrophone(_:)))
        systemDefault.state = settings.inputDeviceUID == nil ? .on : .off
        mics.addItem(systemDefault)
        mics.addItem(.separator())
        for device in AudioDevices.inputDevices() {
            let entry = item(device.name, #selector(chooseMicrophone(_:)))
            entry.representedObject = device.uid
            entry.state = settings.inputDeviceUID == device.uid ? .on : .off
            mics.addItem(entry)
        }
        menu.addItem(submenu("Микрофон", mics))

        let sounds = item("Звуки", #selector(toggleSounds))
        sounds.state = settings.soundsEnabled ? .on : .off
        menu.addItem(sounds)

        let login = item("Запускать при входе", #selector(toggleLaunchAtLogin))
        login.state = SMAppService.mainApp.status == .enabled ? .on : .off
        menu.addItem(login)

        menu.addItem(.separator())
        let copyLast = item("Скопировать последнюю диктовку", #selector(copyLastDictation))
        copyLast.isEnabled = controller.lastText != nil
        menu.addItem(copyLast)
        menu.addItem(item("Открыть папку модели", #selector(revealModel)))
        menu.addItem(.separator())
        menu.addItem(NSMenuItem(title: "Выйти", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
    }

    private var statusLine: String {
        switch engineState {
        case .downloading(let progress): return "Скачиваю модели: \(Int(progress * 100))%"
        case .loading: return "Загружаю модели…"
        case .failed(let message): return message
        case .ready:
            if !AXIsProcessTrusted() { return "Нужен доступ к Универсальному доступу" }
            return "Удерживайте \(settings.holdKey.shortTitle) и говорите"
        }
    }

    private func item(_ title: String, _ action: Selector) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: "")
        item.target = self
        return item
    }

    private func disabled(_ title: String) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        item.isEnabled = false
        return item
    }

    private func submenu(_ title: String, _ submenu: NSMenu) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
        item.submenu = submenu
        return item
    }

    // MARK: - Actions

    @objc private func chooseLanguage(_ sender: NSMenuItem) {
        if let raw = sender.representedObject as? String, let language = DictationLanguage(rawValue: raw) {
            settings.language = language
        }
    }

    @objc private func chooseRussianEngine(_ sender: NSMenuItem) {
        if let raw = sender.representedObject as? String, let engine = RussianEngine(rawValue: raw) {
            settings.russianEngine = engine
        }
    }

    @objc private func chooseHoldKey(_ sender: NSMenuItem) {
        if let raw = sender.representedObject as? String, let key = HoldKey(rawValue: raw) {
            settings.holdKey = key
            keys.holdKey = key
        }
    }

    @objc private func chooseMicrophone(_ sender: NSMenuItem) {
        settings.inputDeviceUID = sender.representedObject as? String
    }

    @objc private func toggleSounds() {
        settings.soundsEnabled.toggle()
    }

    @objc private func toggleLaunchAtLogin() {
        do {
            if SMAppService.mainApp.status == .enabled {
                try SMAppService.mainApp.unregister()
            } else {
                try SMAppService.mainApp.register()
            }
        } catch {
            pill.flash("Не получилось: \(error.localizedDescription)", seconds: 3)
        }
    }

    @objc private func copyLastDictation() {
        guard let text = controller.lastText else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
    }

    @objc private func revealModel() {
        try? FileManager.default.createDirectory(at: models.root, withIntermediateDirectories: true)
        NSWorkspace.shared.open(models.root)
    }

    @objc private func retryModel() {
        prepareModel()
    }

    @objc private func openAccessibilitySettings() {
        startKeyMonitor(prompt: true)
        NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")!)
    }

    @objc private func openMicrophoneSettings() {
        NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone")!)
    }
}

/// The first load error, set from the loaders' queues.
final class FailureBox: @unchecked Sendable {
    private let lock = NSLock()
    private var value: Error?
    func set(_ error: Error) { lock.withLock { if value == nil { value = error } } }
    var error: Error? { lock.withLock { value } }
}
