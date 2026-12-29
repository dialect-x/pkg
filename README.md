# dX packages

Each package is a dX library you can use directly from this Git repository.
Its `lib.dx` declares the public namespaces.
The containing directory is the path you give `dx fetch`.

## Find a package

Use the current dX release to test the [stable packages](stable) together.
This collection was checked with [dX v0.20.0](https://github.com/dialect-x/dx/releases/tag/v0.20.0).
The [incubator](incubator) holds newer APIs.
Check each package’s README for the compiler version it needs.
The next directory groups related work so you can test a whole subject or a single package.

| Subject | Stable | Incubator |
| --- | --- | --- |
| Finance | [Technical analysis](stable/finance/technical-analysis) aggregates bars and computes paired indicators. | |
| Format | [SVG](stable/format/svg) writes static images from frame rectangles. | [YAML](incubator/format/yaml) reads one document or a stream and writes individual configurations using ordered JSON values. |
| Graphics | [Color](stable/graphics/color) converts RGB and measures contrast. [Frame](stable/graphics/frame) draws rectangles and [Layout](stable/graphics/layout) divides them into rows or columns. | |
| I/O | [Stream](stable/io/stream) handles bounded byte reads and writes. | [Line reader](incubator/io/line-reader) reads bounded UTF-8 lines across chunks. [Mapped file](incubator/io/mapped-file) searches, borrows records and reads ranges using 64-bit offsets. |
| Protocol | | [ACP](incubator/protocol/acp) handles session setup, lists, title changes, prompt turns and permission replies. [MCP](incubator/protocol/mcp) handles request metadata, discovery, tool results and text resources. |
| Simulation | [Physics](stable/simulation/physics) advances points under gravity. | |
| Tooling | [Documentation](stable/tooling/documentation) reads signatures, headings and links. | [Analysis](incubator/tooling/analysis) reads compiler snapshots and finds unused bindings. [Markdown](incubator/tooling/markdown) selects complete sections by row and byte budget. [Measurements](incubator/tooling/measurements) reports nearest-rank percentiles. |
| [UI](stable/ui) | [Components](stable/ui/components), [Editing](stable/ui/editing), [Runtime](stable/ui/runtime) and [Scene](stable/ui/scene) support standalone use and [GUI](stable/ui/gui) programs. [Incremental](stable/ui/incremental) updates derived values on demand. | [Terminal](incubator/ui/terminal) collects bounded multiline drafts and completes slash commands. |
| Vendor | | [SQLite](incubator/vendor/sqlite) returns tables, visits rows or runs a prepared statement over a stream of inputs. |
| Web | [HTML](stable/web/html) renders escaped fragments and pages. | |

### List packages offline

With [dX v0.16.0 or later](https://github.com/dialect-x/dx/blob/v0.16.0/docs/spec/dependencies.md#discovering-packages), run these commands from the repository root.

```sh
dx deps --registry .
dx deps --json --registry stable/graphics
```

The first command gives the directories to use in Git pins.
The second limits the scan to one subject and reports paths relative to `stable/graphics`.
Both read the existing library declarations without fetching dependencies.
The v0.15.0 release can inspect a single library with `dx deps --json DIR`.

The table above highlights the subjects.
The declarations are the package list, so adding a library needs no central index.

### Search across subjects

With dX v0.19.0 or later, search from the collection root with [`--subject`](https://github.com/dialect-x/dx/blob/v0.19.0/docs/spec/dependencies.md#finding-a-package-by-subject).

```sh
dx deps --registry --subject ui .
dx deps --json --registry --subject graphics .
```

Both searches list [Scene](stable/ui/scene) at `stable/ui/scene` and [SVG](stable/format/svg) at `stable/format/svg`.
Use those exact directories in a [project that combines them](stable/ui#use-two-packages-together).
The command matches parent directory names and optional `@subject` lines in a library header.
Earlier dX releases ignore the header labels when listing packages.

Pipe the matching directories to [`dx test --files0-from -`](https://github.com/dialect-x/dx/blob/v0.19.0/docs/spec/tests.md#reading-test-paths) to test every match from the collection root.

```sh
dx deps --registry --subject ui --print0 . | dx test --workspace . --files0-from -
```

This includes [Color](stable/graphics/color) and [SVG](stable/format/svg) outside the UI directories.
The pipe preserves paths containing spaces or newlines.
An empty search reports `No tests found` and exits with status 1 without running other suites.

### Test a package and its consumers

With dX v0.19.0 or later, use [`--affected`](https://github.com/dialect-x/dx/blob/v0.19.0/docs/spec/dependencies.md#selecting-affected-packages) to check a change across subjects.
Run these commands from the collection root after editing Frame.

```sh
dx deps --registry --affected stable/graphics/frame .
dx deps --registry --affected stable/graphics/frame --print0 . | dx test --workspace . --files0-from -
```

Both commands select [Frame](stable/graphics/frame), [SVG](stable/format/svg), [Scene](stable/ui/scene) and [GUI](stable/ui/gui).
GUI depends on Frame through Scene.
Repeat `--affected` with another package directory to test the combined selection once.
With v0.18.0, run the [whole collection](#test-the-collection) or pass those four directories to `dx test --workspace .`.

### Choose packages to pin together

With dX v0.20.0 or later, use [`--pin-group`](https://github.com/dialect-x/dx/blob/v0.20.0/docs/spec/dependencies.md#finding-packages-to-pin-together) when preparing a revision for several consumers.
For example, compare the two selections for [Components](stable/ui/components).

```sh
dx deps --registry --affected stable/ui/components .
dx deps --registry --pin-group stable/ui/components .
```

The first command selects Components and GUI for testing.
The second follows local dependencies in both directions and finds nine packages.
For example, GUI also needs Scene, which uses Frame and Layout.
SVG uses the same pair, so it belongs to that group even though it does not import Components.

The group is a conservative list for the whole checkout.
An application that pins just Frame and Layout can [update them separately](#update-one-package-at-a-time).
Adding Scene to that application would tie both packages to Scene’s revision.

## Try a package

With [dX](https://github.com/dialect-x/dx) on your path, run the package tests and its README example from this checkout.

```sh
dx test stable/graphics/layout
dx test stable/graphics/layout/README.md
dx deps --json stable/graphics/layout
git rev-parse HEAD
```

In a separate project, put the following declaration in `lib.dx`.
Replace `FULL_COMMIT_ID` with the full ID printed by Git.
The last argument chooses one directory at that commit.

```lisp
(library "example"
  (depend ui
    (git "https://github.com/dialect-x/pkg.git" "FULL_COMMIT_ID" "stable/graphics/layout")))
```

Use a prefix of your choice in place of `ui`.
Save this example as `boxes.test.dx` in that project.

```lisp
(import ui/layout :as l)

(test "the far edge belongs to the next box"
  (let box (new l/Box 2 3 4 5)
    (and (l/contains box 5 7) (! (l/contains box 6 7)))))
```

Run `dx fetch` and `dx test boxes.test.dx`.
Commit `lib.dx` and `dx.lock` together.
Use `dx fetch --locked` in a fresh checkout.
Tests and builds can then run offline.

### Update one package at a time

With [dX v0.16.0](https://github.com/dialect-x/dx/releases/tag/v0.16.0) or later, the root project can pin independent package directories at different commits.
For example, keep Layout at its first stable revision and take the Frame update with the new batch tests.
In an empty directory, save this as `lib.dx`.

```lisp
(library "panels"
  (depend ui
    (git "https://github.com/dialect-x/pkg.git" "a8cb7a260794f4b4ff5f73a49b34f88fa9ff0df469868c7f29ce4dfb05c9b04c"
      "stable/graphics/layout"))
  (depend draw
    (git "https://github.com/dialect-x/pkg.git" "d39f30857b2476bcd6c2e4a7d409b6a555d2697cfd126ff0fa9eb5506faad2a3"
      "stable/graphics/frame")))
```

Save the following test as `panels.test.dx`.
A seven-pixel row split between two equal tracks gives three pixels to the first panel and four to the second.
Check that [Layout](stable/graphics/layout) and [Frame](stable/graphics/frame) agree on the boundary used for drawing and hit testing.

```lisp
(import ui/layout :as l)
(import draw/canvas)
(import draw/rectangle)
(import std/array)

(test "the first painted pixel belongs to the right panel"
  (let/* [
    (tracks (array/literal _ (l/share 1) (l/share 1)))
    (panels (l/stack (new l/Box 0 0 7 3) true tracks 0))
    (grid (canvas/create 2 1 7 3))
    (_ (canvas/fill grid 1 0 1 1 (rectangle/rgba 0 90 170 255)))]
    (match (canvas/rectangles grid)
      ((:array {x first y 0 width 4 height 3})
        (and (= first 3) (! (l/contains (array/get panels 0) first 0))
          (l/contains (array/get panels 1) first 0)))
      (_ false))))
```

Run `dx fetch`, `dx deps --json` and `dx test panels.test.dx`.
The report shows both commits in one graph.
For the next update, [review a proposed lock](#review-a-new-pin-offline) before replacing the accepted one.
Every reference to the [same package directory](https://github.com/dialect-x/dx/blob/v0.16.0/docs/spec/dependencies.md#resolving-dependencies) must still agree on one commit.

### Review a new pin offline

With [dX v0.20.0](https://github.com/dialect-x/dx/releases/tag/v0.20.0) or later, [prepare a candidate](https://github.com/dialect-x/dx/blob/v0.20.0/docs/spec/dependencies.md#preparing-a-candidate-lock) while keeping `dx.lock` in place.
Start in the panels project above and save the accepted inputs.

```sh
review=$(mktemp -d)
cp lib.dx "$review/accepted.dx"
cp dx.lock "$review/accepted.lock"
```

Replace only the Frame commit in `lib.dx` with `54c6a478f191478f707d9b81c939229dbb6eee20e0e21e0741a123578b7ffc2e`.
Run the following commands in the same shell.

```sh
dx fetch --plan --compare "$review/accepted.dx"
dx fetch --print-lock > "$review/proposed.lock"
dx deps --compare-lock dx.lock --candidate "$review/proposed.lock" --files
cmp dx.lock "$review/accepted.lock"
```

Only `--print-lock` needs Git.
The direct plan shows the new Frame commit.
The lock comparison shows the same digest and no file changes because that revision changed documentation outside Frame.
Layout stays pinned and `cmp` prints nothing.

After review, accept the proposal and rerun the pixel test offline.

```sh
dx fetch --accept-lock "$review/proposed.lock"
cmp dx.lock "$review/proposed.lock"
dx test panels.test.dx
```

If you decline the update, restore `lib.dx` from `$review/accepted.dx` and keep the original lock.
The [shipping example](https://github.com/dialect-x/dx/blob/v0.20.0/docs/guide/package-updates.md) covers a change inside a dependency and an optional waiting period.

### Move the reviewed packages offline

With [dX v0.18.0](https://github.com/dialect-x/dx/releases/tag/v0.18.0) or later, start in the panels project after accepting the Frame update.
Export the two packages and copy the project files separately.
The commands below use a temporary directory for the receiving project.

```sh
transfer=$(mktemp -d) &&
  dx fetch --locked --export "$transfer/packages" &&
  mkdir "$transfer/panels" &&
  cp lib.dx dx.lock panels.test.dx "$transfer/panels/"
```

Move the exported packages aside after the restore to check that the receiving project can run on its own.

```sh
(
  cd "$transfer/panels" &&
    dx fetch --locked --from ../packages &&
    mv ../packages ../offline &&
    dx test panels.test.dx
) && cmp dx.lock "$transfer/panels/dx.lock"
```

The pixel test should pass without Git and `cmp` should print nothing.
Each project now has its own copy of the two packages.
See the [warehouse example](https://github.com/dialect-x/dx/blob/v0.18.0/releases/v0.18.0.md) to transfer a package along with its own dependency.

## Test the collection

Run from the root of this checkout.
The workspace includes sibling packages, so the collection tests work offline.
A [Git client](stable/ui#use-two-packages-together) installs the required packages from the selected commit.

```sh
dx fmt --check .
dx test --workspace . stable incubator
dx test --workspace . --markdown stable incubator
```

To test one package, replace `stable incubator` with its directory.
Use `dx deps --workspace . --json stable/ui/gui` to see which packages a GUI client receives.

## Add a package

Start in `incubator/<subject>/<name>/` with a library declaration, source, tests and a README with a runnable example.
Use an issue for a proposal that has no implementation yet.
Choose a short lowercase subject and reuse an existing one where possible.
When another subject helps readers find the package, add a label in the [module header](stable/format/svg/lib.dx) and leave an empty line before the declaration comment.
Keep one library directory and use it for every consumer.
Check [the contributor guide](AGENTS.md) before opening a pull request.

A move to `stable` follows a successful test on the released compiler and a check from an independent consumer.
Update the commit and directory together when adopting a moved package.
Older pins continue to select the files at their original paths.

Other registries can group libraries differently.
A Git URL, a full commit and a library directory are enough to use the same workflow.

## License

[CC0 1.0 Universal](LICENSE)
