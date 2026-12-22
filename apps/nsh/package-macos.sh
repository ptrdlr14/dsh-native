#!/bin/bash
# Build an independently distributable client from a clean set of inputs.
set -euo pipefail
cd "$(dirname "$0")"

version=${1:-$(plutil -extract version raw -o - nsh.json)}
build=${2:-$(plutil -extract build raw -o - nsh.json)}
out=${3:-"$PWD/dist/release"}
if [[ ! $version =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ || ! $build =~ ^[1-9][0-9]*$ ]]; then
  echo 'Expected a version such as 0.1.0 and a positive integer build number.' >&2
  exit 2
fi
arch=$(uname -m)
[[ $(uname -s) == Darwin && $arch == arm64 ]] || { echo 'This package targets Apple Silicon Macs.' >&2; exit 2; }
[[ $(nsh --version) == 'nsh 0.10.1 '* ]] || { echo 'Install NSH 0.10.1.' >&2; exit 2; }
# Prefer the runtime shipped and verified with this exact CLI, even if Rust is installed.
runtime="$(dirname "$(command -v nsh)")/../runtime"
if [[ -z ${NSH_RUNTIME:-} && -x "$runtime/macos/nsh-macos-app" ]]; then
  export NSH_RUNTIME="$(cd "$runtime" && pwd)"
fi
stage=$(mktemp -d "${TMPDIR:-/tmp}/cordis-macos.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/app" "$out"
cp -R App.tsx Preview.tsx App.test.tsx src assets nsh.json tsconfig.json "$stage/app/"
cp ../../packages/interaction/semantic-actions/src/read-values.ts "$stage/app/src/read-values.ts"
icon="$PWD/../desktop/resources/icon-macos.png"
(
  cd "$stage/app"
  nsh check
  nsh build
  nsh test
  nsh test --target macos --headless
  nsh package --target macos --icon "$icon" --app-version "$version" --build "$build" --sign - --out "$stage/package"
)
name="Cordis-Desktop-${version}-${build}-macos-${arch}.zip"
app="$stage/package/Cordis Desktop.app"
ditto -c -k --keepParent "$app" "$stage/$name"
ditto -x -k "$stage/$name" "$stage/unpacked"
app="$stage/unpacked/Cordis Desktop.app"
plist="$app/Contents/Info.plist"
codesign --verify --deep --strict --verbose=2 "$app"
[[ $(plutil -extract CFBundleIdentifier raw -o - "$plist") == local.cordis.desktop.nsh ]]
[[ $(plutil -extract CFBundleShortVersionString raw -o - "$plist") == "$version" ]]
[[ $(plutil -extract CFBundleVersion raw -o - "$plist") == "$build" ]]
executable=$(plutil -extract CFBundleExecutable raw -o - "$plist")
lipo "$app/Contents/MacOS/$executable" -verify_arch arm64
mv "$stage/$name" "$out/$name"
(
  cd "$out"
  shasum -a 256 "$name" > "$name.sha256"
  shasum -a 256 -c "$name.sha256"
)
echo "$out/$name"
