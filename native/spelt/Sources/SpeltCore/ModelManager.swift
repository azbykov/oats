import CryptoKit
import Foundation

public struct ModelFile {
    public let name: String
    public let url: URL
    public let sha256: String
    public let bytes: Int64
}

public struct ModelSpec {
    public let title: String
    /// Folder under the models root, or "" for the root itself.
    public let folder: String
    public let files: [ModelFile]

    public var totalBytes: Int64 { files.reduce(0) { $0 + $1.bytes } }
}

public enum Models {
    /// GigaAM through sherpa-onnx. Whisper is not listed here: WhisperKit
    /// downloads it itself (see `WhisperModel`).
    public static let all = [gigaam]

    private static let gigaamBase = "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-transducer-punct-giga-am-v3-russian-2025-12-16/resolve/a6039be7cee829a9044a69ac0ebaf1c191217c97/"

    public static let gigaam = ModelSpec(title: "GigaAM v3", folder: "sherpa/gigaam-v3-ru", files: [
        ModelFile(name: "tokens.txt", url: URL(string: gigaamBase + "tokens.txt")!,
                  sha256: "39abae20e692998290c574e606f11a9edef2902a1995463fcff63d1490cf22b7", bytes: 13_354),
        ModelFile(name: "decoder.onnx", url: URL(string: gigaamBase + "decoder.onnx")!,
                  sha256: "38fc7475443ea2a26f63211ca350f73ac50fff824ab7a3876ee2bd610c53bbc4", bytes: 4_600_132),
        ModelFile(name: "joiner.onnx", url: URL(string: gigaamBase + "joiner.onnx")!,
                  sha256: "602ff7017a93311aad34df1437c8d7f49911353c13d6eae7a6ee7b041339465c", bytes: 2_712_896),
        ModelFile(name: "encoder.int8.onnx", url: URL(string: gigaamBase + "encoder.int8.onnx")!,
                  sha256: "369f35a71bf288d3b8e0391fabd8dba5f2314088d440bca474056b7b4b6e66bf", bytes: 224_570_820),
    ])
}

public enum ModelError: LocalizedError {
    case checksum(String)
    case http(Int)

    public var errorDescription: String? {
        switch self {
        case .checksum(let name): return "файл \(name) повреждён"
        case .http(let code): return "сервер ответил \(code)"
        }
    }
}

/// Finds models on disk and downloads the missing files, one at a time,
/// checking each against its SHA-256.
public final class ModelManager: NSObject, URLSessionDownloadDelegate {
    private var queue: [(spec: ModelSpec, file: ModelFile)] = []
    private var current: (spec: ModelSpec, file: ModelFile)?
    private var totalBytes: Int64 = 0
    private var doneBytes: Int64 = 0
    private var session: URLSession?
    private var progress: ((Double) -> Void)?
    private var completion: ((Result<Void, Error>) -> Void)?

    /// The models folder Spelt shares with Oats (and Rye): Oats keeps
    /// WhisperKit models under models/ and sherpa-onnx ones under sherpa/, so a
    /// model downloaded by either app is there for the other.
    public let root: URL

    public static let defaultRoot = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("Oats/models", isDirectory: true)

    public init(root: URL = ModelManager.defaultRoot) {
        self.root = root
    }

    /// Before the shared folder Spelt (then called SayMyName) kept its own copies here.
    public static let legacyRoot = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("SayMyName/Models", isDirectory: true)

    /// Moves GigaAM from the old private folder into the shared one, once.
    /// The old whisper.cpp files (ggml-*.bin) are left alone: nothing reads
    /// them any more and the user may delete them.
    public func migrateLegacy() {
        let old = Self.legacyRoot.appendingPathComponent("gigaam-v3-ru", isDirectory: true)
        let new = directory(Models.gigaam)
        let fm = FileManager.default
        guard fm.fileExists(atPath: old.path), !fm.fileExists(atPath: new.path) else { return }
        do {
            try fm.createDirectory(at: new.deletingLastPathComponent(), withIntermediateDirectories: true)
            try fm.moveItem(at: old, to: new)
        } catch {
            log.error("moving GigaAM to the shared folder failed: \(error.localizedDescription)")
        }
    }

    public func directory(_ spec: ModelSpec) -> URL {
        spec.folder.isEmpty ? root : root.appendingPathComponent(spec.folder, isDirectory: true)
    }

    public func url(_ spec: ModelSpec, _ file: ModelFile) -> URL {
        directory(spec).appendingPathComponent(file.name)
    }

    /// Cheap check: every file is there with the expected size.
    public func isPresent(_ spec: ModelSpec) -> Bool {
        spec.files.allSatisfy { size(of: url(spec, $0)) == $0.bytes }
    }

    public func download(_ specs: [ModelSpec], progress: @escaping (Double) -> Void,
                  completion: @escaping (Result<Void, Error>) -> Void) {
        guard session == nil else { return }
        queue = specs.flatMap { spec in
            spec.files.filter { size(of: url(spec, $0)) != $0.bytes }.map { (spec, $0) }
        }
        totalBytes = queue.reduce(0) { $0 + $1.file.bytes }
        doneBytes = 0
        self.progress = progress
        self.completion = completion
        session = URLSession(configuration: .default, delegate: self, delegateQueue: .main)
        next()
    }

    private func next() {
        guard !queue.isEmpty else {
            finish(.success(()))
            return
        }
        let item = queue.removeFirst()
        current = item
        session?.downloadTask(with: item.file.url).resume()
    }

    public func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask,
                    didWriteData bytesWritten: Int64, totalBytesWritten: Int64,
                    totalBytesExpectedToWrite: Int64) {
        guard totalBytes > 0 else { return }
        progress?(Double(doneBytes + totalBytesWritten) / Double(totalBytes))
    }

    public func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        // The temporary file disappears when this method returns: check and move it now.
        guard let (spec, file) = current else { return }
        do {
            if let http = downloadTask.response as? HTTPURLResponse, http.statusCode != 200 {
                throw ModelError.http(http.statusCode)
            }
            guard try Self.sha256(of: location) == file.sha256 else { throw ModelError.checksum(file.name) }
            let destination = url(spec, file)
            try FileManager.default.createDirectory(at: directory(spec), withIntermediateDirectories: true)
            try? FileManager.default.removeItem(at: destination)
            try FileManager.default.moveItem(at: location, to: destination)
            doneBytes += file.bytes
        } catch {
            current = nil
            finish(.failure(error))
        }
    }

    public func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if let error {
            finish(.failure(error))
        } else if current != nil {
            current = nil
            next()
        }
    }

    private func finish(_ result: Result<Void, Error>) {
        guard let completion else { return }
        queue.removeAll()
        session?.invalidateAndCancel()
        session = nil
        self.completion = nil
        completion(result)
    }

    private func size(of url: URL) -> Int64 {
        (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? Int64) ?? -1
    }

    public static func sha256(of url: URL) throws -> String {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        var hasher = SHA256()
        while let chunk = try handle.read(upToCount: 8 << 20), !chunk.isEmpty {
            hasher.update(data: chunk)
        }
        return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }
}
