# dX packages

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://dialect-x.com/brand/head-dark.svg">
  <img align="right" width="80" src="https://dialect-x.com/brand/head-light.svg" alt="dialect-X lynx">
</picture>

Each package is a dX library you can use directly from this Git repository.
Its `lib.dx` declares the public namespaces.
The containing directory is the path you give `dx fetch`.
Browse [dX applications](https://github.com/dialect-x/app) to see the packages in use.

## Find a package

Use [dX v0.59.0](https://github.com/dialect-x/dx/releases/tag/v0.59.0) to test the [stable](stable) and [incubator](incubator) packages together.
The collection uses [explicit source exports](https://github.com/dialect-x/dx/blob/v0.26.0/releases/v0.26.0.md#upgrading-from-v0250).
For dX v0.25.0, pin the [last collection with public declarations by default](https://github.com/dialect-x/pkg/tree/f3b429774dcd3c7032facb1450fe12006b34e17983b884de8c4d519e48452fc6).
The [incubator](incubator) holds newer APIs.
Check each package’s README for the compiler version it needs.
The next directory groups related work so you can test a whole subject or a single package.

| Subject | Stable | Incubator |
| --- | --- | --- |
| Collections | | [Rope](incubator/collections/rope) shares text between edits and snapshots. [Weighted LRU](incubator/collections/weighted-lru) caches recent values with limits on count and total weight. |
| Finance | [Technical analysis](stable/finance/technical-analysis) aggregates bars and computes paired indicators. | |
| Format | [SVG](stable/format/svg) writes static images from frame rectangles. | [Tar](incubator/format/tar) indexes archives and writes reproducible file bundles in memory. [YAML](incubator/format/yaml) reads one document or a stream and writes individual configurations using ordered JSON values. |
| Graphics | [Color](stable/graphics/color) converts RGB and measures contrast. [Frame](stable/graphics/frame) draws rectangles and [Layout](stable/graphics/layout) divides them into rows or columns. Its Wasm interfaces support [hit testing](stable/graphics/layout/README.md#test-a-point-through-wasm) and [track allocation](stable/graphics/layout/README.md#allocate-tracks-through-wasm). | |
| I/O | [Stream](stable/io/stream) handles bounded byte reads and writes. | [Line reader](incubator/io/line-reader) encodes bounded UTF-8 lines and reads them across chunks. [Memory mapping](incubator/io/mapped-file) exposes shared, private and anonymous mappings through WIT. |
| Protocol | | [ACP](incubator/protocol/acp) handles session setup, lists, configuration, plans, command menus, title changes, usage updates, prompt turns and permission replies. [LSP](incubator/protocol/lsp) tracks documents, [prepares edits](incubator/protocol/lsp/README.md#prepare-a-document-edit), [completes calls with imports](incubator/protocol/lsp/README.md#complete-a-call-and-add-an-import), groups call sites, [highlights parameters](incubator/protocol/lsp/README.md#show-the-active-parameter), [suggests argument labels](incubator/protocol/lsp/README.md#name-a-positional-argument) and [updates diagnostics](incubator/protocol/lsp/README.md#publish-project-diagnostics). [MCP](incubator/protocol/mcp) handles initialization, request metadata, discovery, tool calls, results and text resources. [Raft](incubator/protocol/raft) replicates a log across nodes through a transport-independent state machine. [Service](incubator/protocol/service) declares typed methods and dispatches them through CLI, JSON-RPC, MCP, HTTP and WebSocket adapters. |
| Simulation | [Physics](stable/simulation/physics) advances points under gravity. | |
| Tooling | [Documentation](stable/tooling/documentation) reads signatures, headings and links. | [Analysis](incubator/tooling/analysis) finds unread names, unit mismatches and repeated encoding in compiler snapshots. [Markdown](incubator/tooling/markdown) selects complete sections by row and byte budget. [Measurements](incubator/tooling/measurements) reports nearest-rank percentiles. [Shell formatting](incubator/tooling/shell-format) converts literal operands to a bounded byte sequence. [Shell patterns](incubator/tooling/shell-pattern) match strings and trim matching prefixes and suffixes. [Shell words](incubator/tooling/shell-words) renders literal argument vectors and process pipelines for a POSIX shell. [Usage report](incubator/tooling/usage-report) streams ACP session snapshots to CSV. [WIT C](incubator/tooling/wit-c) generates native providers for WebAssembly components. |
| [UI](stable/ui) | [Components](stable/ui/components), [Editing](stable/ui/editing), [Runtime](stable/ui/runtime) and [Scene](stable/ui/scene) support standalone use and [GUI](stable/ui/gui) programs. [Incremental](stable/ui/incremental) updates derived values on demand. | [Terminal](incubator/ui/terminal) collects bounded multiline drafts and extends literal choices by whole graphemes. [TUI](incubator/ui/tui) renders terminal frames, navigates expandable lists and [filters choices while typing](incubator/ui/tui#choose-a-value-while-typing). |
| Vendor | | [SQLite](incubator/vendor/sqlite) exposes connections, prepared statements, incremental blobs, online backups and WAL checkpoints through WIT. |
| Web | [HTML](stable/web/html) renders escaped fragments and pages. | |

[Run a native host](tools/README.md) with the SQLite and memory mapping providers from dX or C.
[Build the host and guest offline](incubator/tooling/wasi-host) from one Git pin with a dX command that supports `--unpack-tree`.

### List packages offline

[List the libraries](https://github.com/dialect-x/dx/blob/v0.16.0/docs/spec/dependencies.md#discovering-packages) from the repository root.

```sh
dx deps --registry .
dx deps --json --registry stable/graphics
```

The first command gives the directories to use in Git pins.
The second limits the scan to one subject and reports paths relative to `stable/graphics`.
Both read the existing library declarations without fetching dependencies.

The table above highlights the subjects.
The declarations are the package list, so adding a library needs no central index.

### Find a package by module

List the packages that expose `view`, then narrow the search to the web subject.

```sh
dx deps --registry --exposes view .
dx deps --registry --exposes view --subject web --json .
```

The first search finds `mapped-file`, `gui` and `html`.
The second finds just [HTML](stable/web/html) and gives its directory for a pin.
Use [**dX: Find Workspace Package...**](https://github.com/dialect-x/dx/blob/v0.55.0/plugins/vscode/README.md#find-a-workspace-package) in VS Code to search the current declarations, including unsaved changes.

### Try a commit before accepting it

Start in the parent of this checkout with `pkg` as its directory name and no existing `client` or `review` directory.
Search the committed tree, prepare a proposed dependency named `page` and try its API.

```sh
revision=$(git -C pkg rev-parse HEAD)
dx new --lib client
dx fetch --workspace . --registry ../pkg "$revision" \
  --name html --exposes view --propose page review --with-lock client
dx deps --workspace . --compare-lock --candidate review client
dx eval --workspace . --project client --candidate review --import page/view \
  '(view/render (view/text "Ada & Lin"))'
```

Expect `"Ada &amp; Lin" : text/T`.
The proposal adds three files to the lock and leaves the client's saved manifest unchanged.
The relative path `../pkg` starts in the client directory.
For a shareable pin, use [a public repository and full revision](https://github.com/dialect-x/dx/blob/v0.55.0/releases/v0.55.0.md#find-the-html-library) instead.

After reviewing `review/lib.dx` and `review/dx.lock`, accept the change and check the locked graph.

```sh
dx fetch --workspace . --accept-update review client
dx fetch --workspace . --locked client
```

### Search across subjects

Search from the collection root with [`--subject`](https://github.com/dialect-x/dx/blob/v0.19.0/docs/spec/dependencies.md#finding-a-package-by-subject).

```sh
dx deps --registry --subject ui .
dx deps --json --registry --subject graphics .
```

Both searches list [Scene](stable/ui/scene) at `stable/ui/scene` and [SVG](stable/format/svg) at `stable/format/svg`.
Use those exact directories in a [project that combines them](stable/ui#use-two-packages-together).
The command matches parent directory names and optional `@subject` lines in a library header.

Pipe the matching directories to [`dx test --files0-from -`](https://github.com/dialect-x/dx/blob/v0.19.0/docs/spec/tests.md#reading-test-paths) to test every match from the collection root.

```sh
dx deps --registry --subject ui --print0 . | dx test --workspace . --files0-from -
```

This includes [Color](stable/graphics/color) and [SVG](stable/format/svg) outside the UI directories.
The pipe preserves paths containing spaces or newlines.
An empty search reports `No tests found` and exits with status 1 without running other suites.

### Test a package and its consumers

Use [`--affected`](https://github.com/dialect-x/dx/blob/v0.19.0/docs/spec/dependencies.md#selecting-affected-packages) to check a change across subjects.
Run these commands from the collection root after editing Frame.

```sh
dx deps --registry --affected stable/graphics/frame .
dx deps --registry --affected stable/graphics/frame --print0 . | dx test --workspace . --files0-from -
```

Both commands select [Frame](stable/graphics/frame), [SVG](stable/format/svg), [Scene](stable/ui/scene) and [GUI](stable/ui/gui).
GUI depends on Frame through Scene.
Repeat `--affected` with another package directory to test the combined selection once.

### Choose packages to pin together

Use [`--pin-group`](https://github.com/dialect-x/dx/blob/v0.20.0/docs/spec/dependencies.md#finding-packages-to-pin-together) when preparing a revision for several consumers.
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

### Bundle an editor buffer

The [LSP](incubator/protocol/lsp) and [tar](incubator/format/tar) libraries work without an editor.
An LSP position counts UTF-16 code units, while an archive stores bytes.
This example keeps the document URI separate from the relative name inside the archive.

Create `lib.dx` in an empty directory.

```lisp
(library "other"
  (depend language (git "https://github.com/dialect-x/pkg.git" "d526276c212f60c2b3ee85e17c3625382748d50f414f894ffc6c1c37aac685e2" "incubator/protocol/lsp"))
  (depend binary (git "https://github.com/dialect-x/pkg.git" "d526276c212f60c2b3ee85e17c3625382748d50f414f894ffc6c1c37aac685e2" "incubator/format/tar")))
```

Save the test as `buffer.test.dx`.

```lisp
(import language/document)
(import binary/archive)
(import std/array)
(import std/utf8)

(test "three UTF-16 units take five UTF-8 bytes"
  (let/* [
    (doc (document/open (new document/Item "untitled:greeting" "text" 1 "A🙂")))
    (data (match (utf8/encode (get (document/item doc) text)) ((Ok bytes) bytes) (_ (return false))))
    (files (array/literal _ (new archive/Input "greeting.txt" data)))
    (bytes (match (archive/write files 2048) ((Ok out) out) (_ (return false))))]
    (and
      (match (document/maybe-position doc 3) ((Some {line 0 character 3}) true) (_ false))
      (match (archive/read bytes 1)
        ((Ok (:array {path "greeting.txt" start at end end})) (= (- end at) 5))
        (_ false)))))
```

Run `dx fetch` and `dx test buffer.test.dx`.
Copy the two source files and `dx.lock` into a fresh directory and run `dx fetch --locked` to reproduce the same inputs.
The same LSP pin provides `language/navigation` for [grouping calls](incubator/protocol/lsp/README.md#report-calls).

### Update one package at a time

The root project can pin independent package directories at different commits.
Start with Frame at the revision that introduced explicit dX exports and Layout at the next revision.
In an empty directory, save this as `lib.dx`.

```lisp
(library "panels"
  (depend ui
    (git "https://github.com/dialect-x/pkg.git" "f6e16e6d60c3cfd60dbc7037dc9a19398b2fc17a66ff3a1cae53bce0fe709df6"
      "stable/graphics/layout"))
  (depend draw
    (git "https://github.com/dialect-x/pkg.git" "c9e602961dc6f3a4a41cff6b2b54bc2e701a00e32a89b3dae9a0fa5f65ce08d9"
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

[Prepare an update](https://github.com/dialect-x/dx/blob/v0.35.0/docs/spec/dependencies.md#accepting-a-manifest-and-lock-together) in a separate directory.
Start in the panels project above.
The proposed manifest changes only the Frame commit.
dX saves the original manifest and lock in `proposal/base` and starts the review with a separate copy of each file.

```sh
review=$(mktemp -d)
proposal=$review/proposal
next=f6e16e6d60c3cfd60dbc7037dc9a19398b2fc17a66ff3a1cae53bce0fe709df6
dx fetch --prepare-update "$proposal" --pin draw "$next"
dx fetch --plan --candidate "$proposal"
```

After approving the Git request, resolve the proposal and inspect the two interfaces in the same shell.
Only `--resolve-update` needs Git.

```sh
dx fetch --resolve-update "$proposal"
dx deps --compare-lock --candidate "$proposal" --files
dx deps --json --candidate "$proposal" > "$review/graph"
dx help --library . --dependency draw --candidate "$proposal" --search rgba
dx deps --wit --dependency ui --candidate "$proposal" --target provider
dx check --candidate "$proposal" panels.test.dx
dx test --candidate "$proposal" panels.test.dx
dx test panels.test.dx
cmp lib.dx "$proposal/base/lib.dx"
cmp dx.lock "$proposal/base/dx.lock"
```

The direct plan shows the new Frame commit.
The lock comparison shows the same digest and no file changes because that revision updated guides outside Frame.
Layout stays pinned and the pixel test passes with both versions.
For an update that changes declarations, [compare the dX and WIT reports](#compare-dx-and-wit-changes).

If you decline the update, the accepted project is ready to use.
To continue the example, install the reviewed files and compare the resulting graph.
Keep the proposal in trusted storage and pause readers and writers during installation.
dX checks both files against the saved baseline, verifies the local snapshots and restores the manifest if replacing the lock fails.
The two replacements are separate, so keep the baseline until you have checked the result.

```sh
dx fetch --accept-update "$proposal"
cmp lib.dx "$proposal/lib.dx"
cmp dx.lock "$proposal/dx.lock"
dx deps --json | cmp - "$review/graph"
dx test panels.test.dx
```

The [shipping example](https://github.com/dialect-x/dx/blob/v0.35.0/docs/guide/package-updates.md) covers a change inside a dependency and an optional waiting period.

### Move the reviewed packages offline

Start in the panels project after accepting the Frame update.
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

### Send just the new package

Keep both projects and the `next` and `transfer` variables from the previous steps.
Propose [Color](stable/graphics/color) at the same revision as Frame and Layout.
Run these commands in the sending project.

```sh
proposal=$transfer/proposal
dx fetch --prepare-update "$proposal"
cat >| "$proposal/lib.dx" <<DX
(library "panels"
  (depend ui (git "https://github.com/dialect-x/pkg.git" "$next" "stable/graphics/layout"))
  (depend draw (git "https://github.com/dialect-x/pkg.git" "$next" "stable/graphics/frame"))
  (depend palette (git "https://github.com/dialect-x/pkg.git" "$next" "stable/graphics/color")))
DX
dx fetch --plan --candidate "$proposal"
```

Check that the only addition is Color.
After reviewing the Git request, try a swatch alongside the existing pixel test.
The extra test has a separate file name so ordinary test discovery can still use the original manifest.

```sh
dx fetch --resolve-update "$proposal"
dx deps --compare-lock --candidate "$proposal"
cat > swatch.dx <<'DX'
(import palette/color)

(test "the panel swatch has a blue level of 170"
  (match (color/parse "#005AAA")
    ((Some swatch) (= (color/level swatch (variant color/Channel Blue)) 170))
    (_ false)))
DX
dx test --candidate "$proposal" panels.test.dx swatch.dx
dx test panels.test.dx
```

Use the [receiver's earlier lock](https://github.com/dialect-x/dx/blob/v0.35.0/docs/guide/package-updates.md#send-only-new-snapshots) to skip the two snapshots it already has.
Preview the transfer and export the new package before installing the update.
Pause access to each project while replacing its files.

```sh
dx fetch --locked --plan --candidate "$proposal" --since-lock "$transfer/panels/dx.lock"
dx fetch --locked --export "$transfer/update" --candidate "$proposal" --since-lock "$transfer/panels/dx.lock"
dx fetch --accept-update "$proposal"
mv swatch.dx color.test.dx
dx fetch --locked --plan . "$transfer/panels"
```

The first report leaves just Color to send.
The export lists all three packages and copies only the Color snapshot.
The last report counts Layout and Frame twice under `requested` and once each under `transfer`.

| Selection | Snapshots | Files | Source bytes |
| --- | ---: | ---: | ---: |
| Both projects requested | 5 | 29 | 46,367 |
| Both projects together | 3 | 16 | 25,653 |
| Update only | 1 | 3 | 4,939 |

Send the entire `proposal` directory with its `base` files.
Include the swatch test and the new snapshot in the same transfer.
Verify the received files before using them.
The receiving project can now review all three packages offline.
Check the original project again before installing the proposal.

```sh
cp color.test.dx "$transfer/panels/swatch.dx"
(
  set -e
  cd "$transfer/panels"
  dx fetch --locked --from ../update --candidate ../proposal
  mv ../update ../delivered
  dx test --candidate ../proposal panels.test.dx swatch.dx
  dx test panels.test.dx
  dx fetch --accept-update ../proposal
  mv swatch.dx color.test.dx
  dx test panels.test.dx color.test.dx
)
cmp lib.dx "$transfer/panels/lib.dx"
cmp dx.lock "$transfer/panels/dx.lock"
```

### Restore a clean project from two transfers

You can [restore from both directories](https://github.com/dialect-x/dx/blob/v0.22.0/docs/spec/dependencies.md#restoring-snapshots-without-git) on a new machine.
Copy just the project files and let the lock select the snapshots.

```sh
mkdir "$transfer/fresh" &&
  cp lib.dx dx.lock panels.test.dx color.test.dx "$transfer/fresh/" &&
  (
    cd "$transfer/fresh" &&
      dx fetch --locked --from ../offline --from ../delivered &&
      dx test panels.test.dx color.test.dx
  ) && cmp dx.lock "$transfer/fresh/dx.lock"
```

The two tests should pass and the lock should stay unchanged.
The first directory supplies Layout and Frame.
The second supplies Color.
A damaged snapshot in the first directory stops the restore even when the second contains a valid copy.
If the receiver has lost both its cache and the original export, send a [full export](#move-the-reviewed-packages-offline) without `--since-lock`.

### Compare dX and WIT changes

An update can change a Wasm interface without changing the declarations available to a dX caller.
This example uses two published revisions of [SQLite](incubator/vendor/sqlite) and the [C binding generator](incubator/tooling/wit-c).
Start in an empty directory with [dX v0.35.0](https://github.com/dialect-x/dx/releases/tag/v0.35.0), Git and `wasm-tools`.
Leave room for a new `proposal` directory beside the project.
Save SQLite’s [WIT package](https://github.com/dialect-x/dx/blob/v0.28.0/docs/spec/components.md#comparing-a-wit-package) before preparing the update.
Omit `--target` because this package provides interfaces without defining a client world.

```sh
first=b376de80cbfe22f6112b4a33ef2dfb9eaab7deee8f3c79500e4e2cfaf1be75ec
second=93080f08ba0a185570d447e84d68031e7e0ad11980c51b9d492203beb1aaef3f
cat > lib.dx <<DX
(library "audit"
  (depend db (git "https://github.com/dialect-x/pkg.git" "$first" "incubator/vendor/sqlite"))
  (depend gen (git "https://github.com/dialect-x/pkg.git" "$first" "incubator/tooling/wit-c")))
DX
dx fetch
dx deps --json --wit --dependency db --api >sqlite.json
dx fetch --prepare-update ../proposal --pin db "$second" --pin gen "$second"
dx fetch --plan --candidate ../proposal
```

After reviewing the Git requests, fetch the two proposed packages.

```sh
dx fetch --resolve-update ../proposal
```

The remaining steps work offline.
Compare [public dX declarations](https://github.com/dialect-x/dx/blob/v0.28.0/docs/spec/dependencies.md#comparing-public-dx-declarations) across the two locks and inspect SQLite’s WIT separately.

```sh
dx deps --compare-lock --candidate ../proposal --api >source-changes
dx deps --wit --dependency db --candidate ../proposal --compare-api sqlite.json >wit-changes
cmp lib.dx ../proposal/base/lib.dx
cmp dx.lock ../proposal/base/dx.lock
cat source-changes wit-changes
```

The generator changes three signatures, `binding/direct-header`, `binding/header` and `clang/interface`.
SQLite shows `(api)` because its public dX declarations stay the same.
Its WIT report adds the record `column-metadata` and two connection methods, `check-table` and `table-column-metadata`.

To accept the proposal, pause access to the project and run the following commands in the same directory.
Each `cmp` succeeds silently when the installed data matches the review.

```sh
dx fetch --accept-update ../proposal
cmp lib.dx ../proposal/lib.dx
cmp dx.lock ../proposal/dx.lock
dx deps --compare-lock ../proposal/base/dx.lock --api | cmp - source-changes
dx deps --wit --dependency db --compare-api sqlite.json | cmp - wit-changes
```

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
