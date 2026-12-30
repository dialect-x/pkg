#!/usr/bin/env bash
# Builds the command and its host from one pin after removing the Git origin.
set -euCo pipefail
unset CDPATH
root=$(cd "$(dirname "$0")/../../.." && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/wasi-host.XXXXXXXX")
work=$(cd "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
cd "$work"

# Change the channel and keep the package layout relative to it.
channel="preview channel"
mkdir -p "collection/$channel" client fresh blocked
git -C "$root" ls-files -z -- tooling/wasi-host tooling/wit-c io/mapped-file vendor/sqlite |
  tar -C "$root" -cf - --null -T - | tar -xf - -C "collection/$channel"
git -C collection init -q --template=
git -C collection add .
git -C collection -c user.name=Example -c user.email=example@example.invalid \
  -c core.hooksPath=/dev/null -c commit.gpgsign=false commit -qm Example
pin=$(git -C collection rev-parse HEAD)
cat > client/lib.dx <<DX
(library "client"
  (depend kit (git "../collection" "$pin" "$channel/tooling/wasi-host")))
DX
dx fetch client > expected
cp client/{lib.dx,dx.lock} fresh/
dx fetch --locked --export snapshots client | cmp - expected
mv collection offline
printf '%s\n' '#!/bin/sh' 'touch "${0%/*}/called"' 'exit 72' > blocked/git
chmod +x blocked/git
ln -s git blocked/node
export PATH="$work/blocked:$PATH" DX_CACHE_DIR="$work/fresh-cache"

cd fresh
dx fetch --locked --from ../snapshots | cmp - ../expected
dx fetch --locked --unpack-tree kit source | cmp - ../expected
cmp dx.lock ../client/dx.lock
test "$(find source -name lib.dx | wc -l)" -eq 4
test ! -e "source/$channel/tooling/wasi-host/tools"
for package in tooling/wasi-host tooling/wit-c io/mapped-file vendor/sqlite; do
  diff -r "../offline/$channel/$package/share" "source/$channel/$package/share"
done

cd "source/$channel/tooling/wasi-host"
dx deps --workspace ../../.. --wit --target app --write-adapters app >/dev/null
dx deps --workspace ../../.. --wit --target app --check-adapters app
dx build --workspace ../../.. --target app -o app.wasm
wasm-tools validate app.wasm
wasm-tools component wit app.wasm > retained.wit
grep -Fq 'import dx:sqlite/database@0.1.0;' retained.wit
grep -Fq 'import dx:mmap/mapping@0.1.0;' retained.wit
bash share/build-host.sh "$@" -o host sqlite mmap
./host app.wasm fresh.db > created.out 2> created.err
test -s fresh.db
test ! -s created.out && test ! -s created.err || exit 1
cp fresh.db original.db
if ./host app.wasm fresh.db > repeated.out 2> repeated.err; then exit 1; else test "$?" = 1; fi
test ! -s repeated.out && test ! -s repeated.err || exit 1
cmp fresh.db original.db
test ! -e "$work/blocked/called"
echo 'Offline WASI host and guest checks passed'
