# dX packages

[Layout](layout) divides integer rectangles into rows or columns with fixed lengths, proportional shares and limits.
Each package has a `lib.dx` manifest, source, tests and a runnable example.

## Try a package

With dX v0.15.0, run the tests and the example from the repository root.

```sh
dx test layout/layout.test.dx layout/README.md
dx deps --json layout
```

To use a package in a separate project, copy the full commit ID from `git rev-parse HEAD`.
Replace `FULL_COMMIT_ID` in the following `lib.dx` with that ID.
The last argument selects the package directory.

```lisp
(library "example"
  (depend ui
    (git "https://github.com/dialect-x/pkg.git" "FULL_COMMIT_ID" "layout")))
```

Run `dx fetch` in the project directory and commit `lib.dx` and `dx.lock` together.
Use `dx fetch --locked` in a fresh checkout.
Import the namespace with `(import ui/layout :as l)`.
The prefix `ui` is local to the project.

## License

[CC0 1.0 Universal](LICENSE)
