import AppKit
import Foundation
import SpeltCore

// Command-line self test, no UI:
//   Spelt --transcribe <audio file> [auto|ru|en] [gigaam|whisper]
// prints the text and timings for the given language and Russian engine.
let arguments = CommandLine.arguments
if let index = arguments.firstIndex(of: "--transcribe"), arguments.count > index + 1 {
    func fail(_ message: String) -> Never {
        FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
        exit(1)
    }
    let url = URL(fileURLWithPath: arguments[index + 1])
    let language = DictationLanguage(rawValue: arguments.count > index + 2 ? arguments[index + 2] : "auto") ?? .auto
    let engine = RussianEngine(rawValue: arguments.count > index + 3 ? arguments[index + 3] : "gigaam") ?? .gigaam

    let models = ModelManager()
    models.migrateLegacy()
    guard Models.all.allSatisfy(models.isPresent), WhisperModel.all.allSatisfy({ $0.isPresent(root: models.root) }) else {
        fail("Models not found in \(models.root.path); start the app once to download them")
    }
    let whisper = WhisperTranscriber()
    let router = SpeechRouter(whisper: whisper)
    let group = DispatchGroup()
    let loadStart = Date()
    let loadError = FailureBox()
    group.enter()
    whisper.load(.turbo, root: models.root) { result in
        if case .failure(let error) = result { loadError.set(error) }
        group.leave()
    }
    group.wait()
    group.enter()
    router.detector.load(.base, root: models.root) { result in
        if case .failure(let error) = result { loadError.set(error) }
        group.leave()
    }
    group.wait()
    group.enter()
    router.gigaam.load(directory: models.directory(Models.gigaam)) { result in
        if case .failure(let error) = result { loadError.set(error) }
        group.leave()
    }
    group.wait()
    if let error = loadError.error { fail(error.localizedDescription) }
    print("models loaded in \(Int(Date().timeIntervalSince(loadStart) * 1000)) ms")

    do {
        let samples = try AudioMath.loadFile(url)
        let result = try router.transcribeSync(samples: samples, language: language, russianEngine: engine)
        let share = router.lastEnglishShare.map { String(format: "%.2f", $0) } ?? "-"
        print("audio \(String(format: "%.1f", Double(samples.count) / 16_000)) s, en share \(share), \(result.engine) \(result.language ?? "?"), \(result.milliseconds) ms")
        print("text: \(TextCleanup.clean(result.text))")
        router.unload()
        exit(0)
    } catch {
        router.unload()
        fail(error.localizedDescription)
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
