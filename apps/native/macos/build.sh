#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
app="../.state/macos/Cordis Studio.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
icons="$(mktemp -d)/Studio.iconset"
trap 'rm -rf "$(dirname "$icons")"' EXIT
mkdir -p "$icons"
for size in 16 32 128 256 512; do
  for scale in 1 2; do
    pixels=$((size*scale))
    suffix=""
    if [ "$scale" = 2 ]; then suffix="@2x"; fi
    sips -z "$pixels" "$pixels" ../../desktop/resources/icon-macos.png --out "$icons/icon_${size}x${size}${suffix}.png" >/dev/null
  done
done
iconutil -c icns "$icons" -o "$app/Contents/Resources/CordisStudio.icns"
cp Info.plist "$app/Contents/Info.plist"
swiftc -parse-as-library -swift-version 5 -target "$(uname -m)-apple-macos14.0" ./*.swift -o "$app/Contents/MacOS/CordisStudio"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
printf '%s\n' "$app"
