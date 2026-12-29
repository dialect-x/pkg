#!/usr/bin/env bash
# Checks that a single command can import both native providers.
set -euCo pipefail
tools=$(cd "$(dirname "$0")" && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/combined-host.XXXXXXXX")
work=$(cd "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
cd "$work"
bash "$tools/build-example.sh" both guest
wasm-tools component wit guest/app.wasm > retained
grep -Fq 'import dx:sqlite/database@0.1.0;' retained
grep -Fq 'import dx:mmap/mapping@0.1.0;' retained
for provider in sqlite mmap; do
  bash "$tools/build-host.sh" "$@" -o host "$provider"
  if ./host guest/app.wasm missing.db > "$provider.out" 2> "$provider.err"; then exit 1; else test "$?" = 1; fi
  case $provider in
    sqlite) missing=dx:mmap/mapping@0.1.0 ;;
    mmap) missing=dx:sqlite/database@0.1.0 ;;
  esac
  grep -Fq "component imports instance \`$missing\`" "$provider.err"
  test ! -e missing.db
done

bash "$tools/build-host.sh" "$@" -o host mmap sqlite
if ./host guest/app.wasm extra.db ignored > extra.out 2> extra.err; then exit 1; else test "$?" = 1; fi
test ! -e extra.db
test ! -s extra.err
./host guest/app.wasm 'both providers.db'
test -s 'both providers.db'
if bash "$tools/build-host.sh" -o host mmap mmap > out 2> err; then exit 1; else test "$?" = 2; fi
if CC=false bash "$tools/build-host.sh" -o host sqlite > failed.out 2> failed.err; then exit 1; fi
./host guest/app.wasm after.db
test -s after.db
echo 'Combined provider checks passed'
