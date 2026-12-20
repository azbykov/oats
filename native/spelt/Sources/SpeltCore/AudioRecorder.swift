import AVFoundation
import CoreAudio
import Foundation

public enum AudioError: LocalizedError {
    case noInput
    case converter

    public var errorDescription: String? {
        switch self {
        case .noInput: return "Микрофон недоступен"
        case .converter: return "Не удалось настроить формат звука"
        }
    }
}

/// 16 kHz mono Float32: the format whisper.cpp expects.
public let whisperFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 16_000, channels: 1, interleaved: false)!

/// Records the microphone into memory, resampled to 16 kHz mono.
public final class AudioRecorder {
    /// Normalised loudness 0...1, called on the main thread ~40 times a second.
    public var onLevel: ((Float) -> Void)?

    private var engine: AVAudioEngine?
    private var converter: AVAudioConverter?
    private var samples: [Float] = []
    private let lock = NSLock()

    public private(set) var isRecording = false

    public init() {}

    public func start(deviceUID: String?) throws {
        stopEngine()
        lock.withLock { samples.removeAll(keepingCapacity: true) }

        // A fresh engine per dictation picks up device changes reliably.
        let engine = AVAudioEngine()
        let input = engine.inputNode

        if let deviceUID, let deviceID = AudioDevices.deviceID(forUID: deviceUID), let unit = input.audioUnit {
            var id = deviceID
            AudioUnitSetProperty(unit, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0,
                                 &id, UInt32(MemoryLayout<AudioDeviceID>.size))
        }

        let inFormat = input.outputFormat(forBus: 0)
        guard inFormat.sampleRate > 0, inFormat.channelCount > 0 else { throw AudioError.noInput }
        guard let converter = AVAudioConverter(from: inFormat, to: whisperFormat) else { throw AudioError.converter }
        self.converter = converter

        input.installTap(onBus: 0, bufferSize: 1024, format: inFormat) { [weak self] buffer, _ in
            self?.process(buffer)
        }
        engine.prepare()
        try engine.start()
        self.engine = engine
        isRecording = true
    }

    /// Stops recording and returns everything captured so far.
    public func stop() -> [Float] {
        stopEngine()
        return lock.withLock {
            let out = samples
            samples.removeAll()
            return out
        }
    }

    private func stopEngine() {
        if let engine {
            engine.inputNode.removeTap(onBus: 0)
            engine.stop()
        }
        engine = nil
        converter = nil
        isRecording = false
    }

    private func process(_ buffer: AVAudioPCMBuffer) {
        guard let converter else { return }

        if let channel = buffer.floatChannelData?[0], buffer.frameLength > 0 {
            var sum: Float = 0
            for i in 0..<Int(buffer.frameLength) { sum += channel[i] * channel[i] }
            let rms = sqrt(sum / Float(buffer.frameLength))
            let db = 20 * log10(max(rms, 1e-6))
            let level = min(1, max(0, (db + 55) / 45))
            DispatchQueue.main.async { [weak self] in self?.onLevel?(level) }
        }

        let ratio = whisperFormat.sampleRate / buffer.format.sampleRate
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio) + 64
        guard let out = AVAudioPCMBuffer(pcmFormat: whisperFormat, frameCapacity: capacity) else { return }

        var fed = false
        var error: NSError?
        converter.convert(to: out, error: &error) { _, status in
            if fed {
                status.pointee = .noDataNow
                return nil
            }
            fed = true
            status.pointee = .haveData
            return buffer
        }
        guard error == nil, let data = out.floatChannelData?[0], out.frameLength > 0 else { return }
        let chunk = UnsafeBufferPointer(start: data, count: Int(out.frameLength))
        lock.withLock { samples.append(contentsOf: chunk) }
    }
}

public enum AudioMath {
    public static func rms(_ samples: [Float]) -> Float {
        guard !samples.isEmpty else { return 0 }
        var sum: Float = 0
        for s in samples { sum += s * s }
        return sqrt(sum / Float(samples.count))
    }

    /// Loudest 100 ms window: a better "was anything said" signal than the
    /// overall RMS, which a long pause can pull down.
    public static func peakWindowRMS(_ samples: [Float], window: Int = 1_600) -> Float {
        guard samples.count > window else { return rms(samples) }
        var best: Float = 0
        var i = 0
        while i + window <= samples.count {
            var sum: Float = 0
            for j in i..<(i + window) { sum += samples[j] * samples[j] }
            best = max(best, sqrt(sum / Float(window)))
            i += window / 2
        }
        return best
    }

    /// Reads any audio file and converts it to 16 kHz mono (used by the self test).
    public static func loadFile(_ url: URL) throws -> [Float] {
        let file = try AVAudioFile(forReading: url)
        let format = file.processingFormat
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(file.length)) else {
            throw AudioError.converter
        }
        try file.read(into: buffer)
        guard let converter = AVAudioConverter(from: format, to: whisperFormat) else { throw AudioError.converter }
        let capacity = AVAudioFrameCount(Double(buffer.frameLength) * 16_000 / format.sampleRate) + 1024
        guard let out = AVAudioPCMBuffer(pcmFormat: whisperFormat, frameCapacity: capacity) else { throw AudioError.converter }
        var fed = false
        var error: NSError?
        converter.convert(to: out, error: &error) { _, status in
            if fed {
                status.pointee = .endOfStream
                return nil
            }
            fed = true
            status.pointee = .haveData
            return buffer
        }
        if let error { throw error }
        return Array(UnsafeBufferPointer(start: out.floatChannelData![0], count: Int(out.frameLength)))
    }
}
