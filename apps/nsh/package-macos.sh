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
[[ $(uname -s) == Darwin ]] || { echo 'Use a Mac to build this package.' >&2; exit 2; }
[[ $(nsh --version) == 'nsh 0.10.1 '* ]] || { echo 'Install NSH 0.10.1.' >&2; exit 2; }
# Run tests with the host CLI. Only packaging uses the target's release runtime.
runtime=${NSH_PACKAGE_RUNTIME:-${NSH_RUNTIME:-"$(dirname "$(command -v nsh)")/../runtime"}}
if [[ ! -x "$runtime/macos/nsh-macos-app" ]]; then
  echo 'Set NSH_PACKAGE_RUNTIME to the NSH 0.10.1 arm64 runtime directory.' >&2
  exit 2
fi
runtime=$(cd "$runtime" && pwd)
lipo "$runtime/macos/nsh-macos-app" -verify_arch arm64
stage=$(mktemp -d "${TMPDIR:-/tmp}/cordis-macos.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
# Use the same complete runner on both hosts without fetching an optional linker.
mkdir -p "$stage/app" "$stage/target/macos" "$out"
cp "$runtime/macos/nsh-macos-app" "$stage/target/macos/"
cp -R App.tsx Preview.tsx App.test.tsx src assets nsh.json tsconfig.json "$stage/app/"
cp ../../packages/interaction/semantic-actions/src/read-values.ts "$stage/app/src/read-values.ts"
icon="$PWD/../desktop/resources/icon-macos.png"
(
  cd "$stage/app"
  nsh check
  nsh build
  nsh test
  nsh test --target macos --headless
  NSH_RUNTIME="$stage/target" nsh package --target macos --arch arm64 --icon "$icon" --app-version "$version" --build "$build" --sign - --out "$stage/package"
)
name="Cordis-Desktop-${version}-${build}-macos-arm64.zip"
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
# GitHub's latest/download links need a stable name. The ZIP stays versioned for the CLI updater.
image=Cordis-Desktop-macos-arm64.dmg
mkdir "$stage/image"
ditto "$app" "$stage/image/Cordis Desktop.app"
ln -s /Applications "$stage/image/Applications"
hdiutil create -quiet -fs HFS+ -format UDZO -volname 'Cordis Desktop' -srcfolder "$stage/image" "$stage/$image"
hdiutil verify -quiet "$stage/$image"
mount="$stage/mounted"
mkdir "$mount"
hdiutil attach -quiet -readonly -nobrowse -noautoopen -mountpoint "$mount" "$stage/$image"
trap 'hdiutil detach -quiet "$mount" && rm -rf "$stage"' EXIT
[[ $(readlink "$mount/Applications") == /Applications ]]
codesign --verify --deep --strict "$mount/Cordis Desktop.app"
cmp "$mount/Cordis Desktop.app/Contents/MacOS/$executable" "$app/Contents/MacOS/$executable"
hdiutil detach -quiet "$mount"
trap 'rm -rf "$stage"' EXIT
mv "$stage/$image" "$out/$image"
mv "$stage/$name" "$out/$name"
(
  cd "$out"
  for artifact in "$image" "$name"; do
    shasum -a 256 "$artifact" > "$artifact.sha256"
    shasum -a 256 -c "$artifact.sha256"
  done
)
echo "$out/$image"
echo "$out/$name"
