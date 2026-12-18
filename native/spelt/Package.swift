// swift-tools-version:5.10
import PackageDescription

// SpeltCore is the dictation engine: keys, recording, recognition, insertion.
// Two apps are built from it: Spelt.app (this package's executable) and
// Oats, whose oats-audio sidecar (native/audio) depends on SpeltCore.
//
// Whisper runs through WhisperKit (CoreML), the same engine and model files as
// Oats on Apple Silicon, so the two apps share one download.
//
// sherpa-onnx (GigaAM) is the official prebuilt release, fetched into
// ./Vendor by scripts/fetch-deps.sh. Its dylibs travel next to the binary that
// links SpeltCore: Spelt.app/Contents/Frameworks, or next to oats-audio.
let sherpaLib = Context.packageDirectory + "/Vendor/sherpa-onnx/lib"

let package = Package(
    name: "Spelt",
    platforms: [.macOS(.v14)],
    products: [
        .library(name: "SpeltCore", targets: ["SpeltCore"]),
        .executable(name: "Spelt", targets: ["Spelt"]),
    ],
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
        .target(
            name: "SpeltCore",
            dependencies: [
                "CSherpa",
                .product(name: "WhisperKit", package: "WhisperKit"),
            ],
            path: "Sources/SpeltCore",
            linkerSettings: [
                .unsafeFlags([
                    "-L\(sherpaLib)",
                    // Spelt.app keeps the dylibs in Contents/Frameworks, oats-audio
                    // next to itself; the Vendor path serves development builds.
                    "-Xlinker", "-rpath", "-Xlinker", "@executable_path/../Frameworks",
                    "-Xlinker", "-rpath", "-Xlinker", "@executable_path",
                    "-Xlinker", "-rpath", "-Xlinker", sherpaLib,
                ]),
            ]
        ),
        .executableTarget(
            name: "Spelt",
            dependencies: ["SpeltCore"],
            path: "Sources/Spelt"
        ),
    ]
)
