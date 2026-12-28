# Keep the public Git grant and lock inventory in sync with the GUI manifest.
layout_origin=https://github.com/dialect-x/pkg.git
layout_revision=a8cb7a260794f4b4ff5f73a49b34f88fa9ff0df469868c7f29ce4dfb05c9b04c
layout_directory=stable/graphics/layout
layout_digest=02bca4f9e910adb49998e35cde04cc771366e892497afb3026b50f9a0dd806c1

layout_dependency() {
  printf '(depend ui (git "%s" "%s" "%s"))' "${1:-$layout_origin}" "$layout_revision" "$layout_directory"
}

# The path participates in the digest even when all dX files are unchanged.
verify_layout_lock() {
  python3 - "$1" "$2" "$layout_revision" "$layout_directory" "$layout_digest" <<'PY'
import json
import sys
from pathlib import Path

file, repository, revision, directory, digest = sys.argv[1:]
lock = json.loads(Path(file).read_text())
if lock["version"] != 2 or lock["roots"].get("ui") != "layout":
    raise SystemExit('Expected a direct ui grant in a v2 lock')
expected = dict(repository=repository, commit=revision, directory=directory, digest=digest)
package = lock['libraries']['layout']
if any(package.get(key) != value for key, value in expected.items()):
    raise SystemExit('Layout lock differs from the reviewed repository, commit, directory or digest')
if set(package['files']) != {'layout.dx', 'layout.test.dx', 'lib.dx'} or package['dependencies']:
    raise SystemExit('Review the changed layout package inventory')
PY
}
