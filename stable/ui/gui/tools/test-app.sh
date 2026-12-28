#!/usr/bin/env bash
# Exercises the generator from an independent collection with a different layout.
set -euCo pipefail
root=$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/gui-app.XXXXXXXX")
work=$(cd -P -- "$work" && pwd)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR=$work/cache
cd -- "$work"
channel="collection/preview channel"
package="$channel/ui/gui"
mkdir -p "$channel" fail
git -C "$root" ls-files -z -- ui/gui ui/components ui/scene ui/runtime ui/editing ui/native ui/web \
  graphics/color graphics/frame graphics/layout | tar -C "$root" -cf - --null -T - | tar -xf - -C "$channel"
git -C collection init -q --template=
git -C collection add .
git -C collection -c user.name=Example -c user.email=example@example.invalid \
  -c core.hooksPath=/dev/null -c commit.gpgsign=false commit -qm GUI

# A failed installation must leave the same app name available for a retry.
cat > fail/dx <<'SH'
#!/bin/sh
if [ "$1" = fetch ] && [ "${2-}" = --locked ]; then exit 71; fi
exec "$REAL_DX" "$@"
SH
chmod +x fail/dx
generator="$package/tools/new-app.sh"
real=$(command -v dx)
status=0
REAL_DX=$real PATH="$work/fail:$PATH" bash "$generator" notes editor > failed.log 2>&1 || status=$?
if [[ $status != 71 || -e notes || -L notes ]] || grep -q '^Created ' failed.log; then
  cat failed.log >&2
  echo "Expected setup to fail before publishing notes, got status $status" >&2
  exit 1
fi
bash "$generator" notes editor
cp notes/dx.lock original.lock
mv notes/_build original-build
cd notes
bash app.sh setup
cmp dx.lock ../original.lock
mv ../collection ../offline
bash app.sh check
bash app.sh build
test -s build/app.wasm
grep -Fq '<title>Editor · dX GUI</title>' build/index.html
cmp dx.lock ../original.lock
