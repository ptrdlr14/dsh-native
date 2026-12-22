#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
# Use an already installed CLI. Do not change the user's global mise settings.
if command -v mise >/dev/null && home="$(mise where github:longbridge/nsh@0.10.1 2>/dev/null)" && [[ -x "$home/bin/nsh" ]]; then
  export PATH="$home/bin:$PATH"
fi
nsh --version
if [[ "$1" == release ]]; then shift; exec bash package-macos.sh "$@"; fi
# QuickJS and isolated app builds need a local copy of the portable, dependency-free module.
cp ../../packages/interaction/semantic-actions/src/read-values.ts src/read-values.ts
case "$1" in
  hybrid) cd ../..; shift; exec node --expose-internals --import tsx/esm apps/native/research/hybrid/lab.mjs --macos "$@" ;;
  components) cd ../..; shift; exec node --import tsx/esm apps/native/research/components/lab.mjs --macos "$@" ;;
  chat-design) cd ../..; exec node --expose-internals --import tsx/esm apps/native/research/natural/chat-lab.mjs --design --macos ;;
  chat-cards) cd ../..; exec node --expose-internals --import tsx/esm apps/native/research/natural/chat-lab.mjs --macos ;;
  linked) cd ../..; exec node --expose-internals --import tsx/esm apps/native/research/natural/lab.mjs --macos ;;
  ota) shift; exec node ota.mjs "$@" ;;
  test-ota) exec node test-ota.mjs ;;
  reads) cd ../..; exec node --expose-internals --import tsx/esm apps/nsh/test-reads.mjs ;;
  lab) cd ../..; shift; exec node --import tsx/esm apps/nsh/robot-lab.mjs "$@" ;;
  run) exec nsh run --target macos ;;
  extensions) cd ../..; shift; exec node apps/nsh/extension-build.mjs "$@" ;;
  trials) exec node tests/packages/test.mjs ;;
  package) exec nsh package --target macos --icon ../desktop/resources/icon-macos.png --sign - --out dist ;;
  test)
    nsh check
    nsh build
    nsh test
    ;;
  macos)
    nsh test --target macos --headless
    cd ../..
    exec node --import tsx/esm apps/nsh/test-integration.mjs
    ;;
  *) exit 2 ;;
esac
