#!/bin/bash
# Builds Spelt.app into ./build (release).
set -euo pipefail
cd "$(dirname "$0")/.."

./scripts/fetch-deps.sh
swift build -c release

APP=build/Spelt.app
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$APP/Contents/Frameworks"
cp .build/release/Spelt "$APP/Contents/MacOS/Spelt"
cp Resources/Info.plist "$APP/Contents/Info.plist"
# sherpa-onnx + ONNX Runtime travel inside the app (found via @rpath).
cp Vendor/sherpa-onnx/lib/libsherpa-onnx-c-api.dylib Vendor/sherpa-onnx/lib/libonnxruntime.dylib "$APP/Contents/Frameworks/"

# A stable identity keeps macOS privacy permissions (Accessibility) across
# rebuilds; an ad-hoc signature changes with every build and loses them.
# «Spelt Dev», or the certificate made back when the app was SayMyName.
IDENTITY=$(security find-identity -p codesigning | awk '/"Spelt Dev"|"SayMyName Dev"/ {print $2; exit}')
for lib in "$APP"/Contents/Frameworks/*.dylib; do
    codesign --force --sign "${IDENTITY:--}" "$lib"
done
codesign --force --sign "${IDENTITY:--}" --identifier app.spelt.desktop "$APP"
codesign -d -r- "$APP" 2>&1 | sed -n 's/^designated => /requirement: /p'
echo "Built $APP"
