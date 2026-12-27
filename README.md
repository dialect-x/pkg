# dX packages

Each package is a dX library you can use directly from this Git repository.
Its `lib.dx` declares the public namespaces.
The containing directory is the path you give `dx fetch`.

## Find a package

Browse [stable](stable) for packages tested with dX v0.15.0 or [incubator](incubator) for new APIs and packages that may need a development compiler.
The next directory groups related work so you can test a whole subject or a single package.

| Subject | Stable | Incubator |
| --- | --- | --- |
| Finance | [Technical analysis](stable/finance/technical-analysis) aggregates bars and computes paired indicators. | |
| Graphics | [Frame](stable/graphics/frame) draws rectangles and [Layout](stable/graphics/layout) divides them into rows or columns. | |
| I/O | [Stream](stable/io/stream) handles bounded byte reads and writes. | |
| Simulation | [Physics](stable/simulation/physics) advances points under gravity. | |
| Tooling | [Documentation](stable/tooling/documentation) reads signatures, headings and links. | [Analysis](incubator/tooling/analysis) reads compiler snapshots and finds unused bindings. |
| Web | [HTML](stable/web/html) renders escaped fragments and pages. | |

### List packages offline

With the [development compiler](https://github.com/dialect-x/dx/blob/main/docs/spec/dependencies.md#discovering-packages), run these commands from the repository root.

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

## Add a package

Start in `incubator/<subject>/<name>/` with a library declaration, source, tests and a README with a runnable example.
Use an issue for a proposal that has no implementation yet.
Choose a short lowercase subject and reuse an existing one where possible.
Check [the contributor guide](AGENTS.md) before opening a pull request.

A move to `stable` follows a successful test on the released compiler and a check from an independent consumer.
Update the commit and directory together when adopting a moved package.
Older pins continue to select the files at their original paths.

Other registries can group libraries differently.
A Git URL, a full commit and a library directory are enough to use the same workflow.

## License

[CC0 1.0 Universal](LICENSE)
