#!/usr/bin/env bash
# Exercises file-backed and anonymous mappings through the generated guest imports.
set -euCo pipefail
sparse=false
if [[ ${1:-} == --sparse ]]; then
  sparse=true
  shift
fi
package=$(cd "$(dirname "$0")/.." && pwd -P)
tools=$(cd "$package/../../../tools" && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/mmap-wit.XXXXXXXX")
work=$(cd "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
cd "$work"
bash "$tools/build-host.sh" "$@" -o host mmap
bash "$tools/build-example.sh" mmap guest
cd guest
printf '🍋Hello\nsecond' > 'two lines'
printf 'no newline' > single
: > empty
test "$(../host app.wasm 'two lines')" = 9
test "$(../host app.wasm 'two lines' Hello)" = 4
test "$(../host app.wasm 'two lines' 🍋H)" = 0
test "$(../host app.wasm 'two lines' missing)" = 16
test "$(../host app.wasm 'two lines' '')" = 0
test "$(../host app.wasm empty Hello)" = 0
test "$(../host app.wasm single)" = 10
test "$(../host app.wasm empty)" = 0
if ../host app.wasm missing > ignored 2> diagnostic; then exit 1; else test "$?" = 1; fi
grep -Fq 'ENOENT' diagnostic

mv app.dx line.dx
cp "$package/tools/check.dx.in" app.dx
dx fmt --check app.dx
dx build --target app -o check.wasm
bash "$tools/check-interface.sh" check.wasm mapped-file/wit/mmap.wit dx:mmap/mapping@0.1.0
../host check.wasm verify 'mapped 🍋'
# AddressSanitizer can report success from mlock without making any pages resident.
if [[ ${1:-} != --sanitize ]]; then
  # Reuse one page of lock allowance across two distinct pages without raising a lower limit.
  (
    page_kib=$(( $(getconf PAGESIZE) / 1024 ))
    limit=$(ulimit -Sl)
    if [[ $limit == unlimited || $limit -gt $page_kib ]]; then ulimit -Sl "$page_kib"; fi
    ../host check.wasm lock
  )
fi
printf '\000B\377C\n' > expected
tail -c 5 'mapped 🍋' | cmp expected -
if $sparse; then
  ../host check.wasm sparse large
  printf '\001\002\003\004' > high
  tail -c 4 large | cmp high -
fi
echo 'Memory mapping WIT checks passed'
