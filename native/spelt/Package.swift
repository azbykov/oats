// swift-tools-version:5.10
import PackageDescription

// Whisper runs through WhisperKit (CoreML), the same engine and model files as
// Oats on Apple Silicon, so the two apps share one download.
//
// sherpa-onnx (GigaAM) is the official prebuilt release, fetched into
// ./Vendor by scripts/fetch-deps.sh. build-app.sh copies its dylibs into
// Spelt.app/Contents/Frameworks.
let sherpaLib = Context.packageDirectory + "/Vendor/sherpa-onnx/lib"

let package = Package(
    name: "Spelt",
    platforms: [.macOS(.v14)],
    dependencies: [
        // Same minor version as Oats (native/audio), so model files and the
        // tokenizer layout match.
        .package(url: "https://github.com/argmaxinc/WhisperKit.git", .upToNextMinor(from: "0.18.0")),
    ],
    targets: [
        .systemLibrary(
            name: "CSherpa",
            path: "Sources/CSherpa"
        ),
        .executableTarget(
            name: "Spelt",
            dependencies: [
                "CSherpa",
                .product(name: "WhisperKit", package: "WhisperKit"),
            ],
            path: "Sources/Spelt",
            linkerSettings: [
                .unsafeFlags([
                    "-L\(sherpaLib)",
                    "-Xlinker", "-rpath", "-Xlinker", "@executable_path/../Frameworks",
                    "-Xlinker", "-rpath", "-Xlinker", sherpaLib,
                ]),
            ]
        ),
    ]
)
