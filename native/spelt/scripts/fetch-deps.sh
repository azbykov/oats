#!/bin/bash
# Downloads the prebuilt sherpa-onnx C library (official k2-fsa release)
# into ./Vendor/sherpa-onnx. Run once before `swift build`.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION=2.0.3
NAME="sherpa-onnx-v${VERSION}-osx-arm64-shared-no-tts"
URL="https://github.com/k2-fsa/sherpa-onnx/releases/download/v${VERSION}/${NAME}.tar.bz2"
DEST=Vendor/sherpa-onnx

if [ -f "$DEST/VERSION" ] && [ "$(cat "$DEST/VERSION")" = "$VERSION" ]; then
    echo "sherpa-onnx $VERSION already in $DEST"
    exit 0
fi

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
curl -fL --retry 3 -o "$TMP/lib.tar.bz2" "$URL"
tar -xjf "$TMP/lib.tar.bz2" -C "$TMP"

rm -rf "$DEST"
mkdir -p "$DEST"
cp -R "$TMP/$NAME/include" "$DEST/include"
cp -R "$TMP/$NAME/lib" "$DEST/lib"
echo "$VERSION" > "$DEST/VERSION"
echo "sherpa-onnx $VERSION -> $DEST"
