#!/bin/bash
# Opt-in download. Never run during package installation or application startup.
set -euo pipefail
repo=ptrdlr14/dsh-native
[[ $(uname -s) == Darwin && $(uname -m) == arm64 ]] || { echo 'Requires an Apple Silicon Mac.' >&2; exit 2; }
mode=release
check=false
for opt in "$@"; do
  case "$opt" in
    --ci) mode=ci ;;
    --check) check=true ;;
    *) echo 'Usage: bash apps/nsh/update-macos.sh [--ci] [--check]' >&2; exit 2 ;;
  esac
done
root="$HOME/Applications"
if $check; then root=${TMPDIR:-/tmp}; fi
mkdir -p "$root"
stage=$(mktemp -d "$root/.cordis-update.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
cd "$stage"
if [[ $mode == ci ]]; then
  run=$(gh run list --repo "$repo" --workflow nsh-macos.yml --branch native-dev --status success \
    --json event,databaseId --jq '[.[] | select(.event == "push" or .event == "workflow_dispatch")][0].databaseId // empty')
  [[ $run =~ ^[0-9]+$ ]] || { echo 'No successful NSH CI build.' >&2; exit 1; }
  echo "Downloading $repo build $run"
  gh run download --repo "$repo" "$run" --name cordis-desktop-macos-arm64 --dir "$stage"
else
  tag=$(gh release list --repo "$repo" --exclude-drafts --exclude-pre-releases --limit 100 \
    --json tagName --jq '[.[] | select(.tagName | startswith("nsh-v"))][0].tagName // empty')
  [[ $tag =~ ^nsh-v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo 'No public NSH release. Use --ci to try a development build.' >&2; exit 1; }
  echo "Downloading $repo $tag"
  gh release download --repo "$repo" "$tag" --pattern 'Cordis-Desktop-*-macos-arm64.zip*'
fi
files=(Cordis-Desktop-*-macos-arm64.zip)
file=${files[0]}
[[ ${#files[@]} == 1 && $file =~ ^Cordis-Desktop-([0-9]+\.[0-9]+\.[0-9]+)-([0-9]+)-macos-arm64.zip$ && -f $file ]]
version=${BASH_REMATCH[1]}
build=${BASH_REMATCH[2]}
if [[ $mode == release ]]; then [[ "nsh-v$version" == "$tag" ]]; fi
[[ $(shasum -a 256 "$file") == "$(cat "$file.sha256")" ]] || { echo 'Checksum mismatch.' >&2; exit 1; }
ditto -x -k "$file" unpacked
app='Cordis Desktop.app'
fresh="$stage/unpacked/$app"
target="$root/$app"
plist="$fresh/Contents/Info.plist"
[[ -d $fresh && ! -L $fresh ]]
codesign --verify --deep --strict "$fresh"
id=local.cordis.desktop.nsh
[[ $(plutil -extract CFBundleIdentifier raw -o - "$plist") == "$id" ]]
[[ $(plutil -extract CFBundleShortVersionString raw -o - "$plist") == "$version" ]]
[[ $(plutil -extract CFBundleVersion raw -o - "$plist") == "$build" ]]
lipo "$fresh/Contents/MacOS/CordisDesktop" -verify_arch arm64
echo "Verified Cordis Desktop $version ($build), ad hoc signed, not notarized."
if $check; then exit 0; fi
if pgrep -x CordisDesktop >/dev/null; then echo 'Quit Cordis Desktop before updating.' >&2; exit 1; fi
backup=''
if [[ -e "$target" || -L "$target" ]]; then
  [[ ! -L $target && $(plutil -extract CFBundleIdentifier raw -o - "$target/Contents/Info.plist") == "$id" ]] || {
    echo "Refusing to replace an unrelated app at $target" >&2; exit 1;
  }
  backup=$(mktemp -d "$root/.cordis-previous.XXXXXXXX")
  mv "$target" "$backup/$app"
  echo "Previous app: $backup/$app"
fi
if ! mv "$fresh" "$target"; then
  if [[ -n $backup && ! -e $target ]]; then mv "$backup/$app" "$target"; fi
  exit 1
fi
echo "Installed $target"
