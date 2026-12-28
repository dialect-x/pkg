# Working on dX packages

Read `.local/README.md` first if present.
See [the package guide](README.md) for channels and the Git dependency example.

## Package boundaries

Keep each independent library under its subject with a single `lib.dx` declaring its name and public namespaces.
Give a new library a unique name in this collection and use that name for its directory.
Keep fixtures and private modules inside the package.
Avoid references to a compiler checkout or a sibling package outside its directory.
Use the standard library or explicit dependencies supported by `dx fetch`.
Check that the package works from an unrelated project with a different import prefix.

Use lowercase file names with hyphens between words and singular nouns for modules.
Indent dX by two spaces.
Document every exported form with a single `;` and a third-person summary.
Write one sentence per line of prose and separate paragraphs with a blank line.
Never overwrite unknown local files.

## Verification

Run the affected package first.
With dX v0.16.0 or later on `PATH`, run these checks from the repository root before integrating.

```sh
dx fetch --locked stable/ui/gui
dx fmt --check .
dx test stable incubator
dx test --markdown stable incubator
```

Repeat the stable tests and examples with the released compilers named in [the package guide](README.md#find-a-package).
For changes to GUI templates or launchers, run `bash stable/ui/gui/tools/test-app.sh` with Git access to Layout.
It checks a failed install, a retry and a build with the source collection removed.
Use `dx deps --registry .` with dX v0.16.0 or later to see the paths a consumer can pin.
Keep new packages outside other library roots because discovery stops at the first declaration.
Use `dx deps --json DIR` to inspect one library.
Run `dx fetch` in a separate consumer with a full Git pin, then `dx fetch --locked` in a fresh copy with its lock.
Verify the intended public imports with `dx test` after disconnecting the origin.
Use a unique temporary directory and an absolute `DX_CACHE_DIR` for disposable builds.

Move the complete package when promoting it and update links and consumer examples together.
After a move between repositories, keep links within this collection relative and check external paths and heading fragments against the exact revision they name.
Check incoming changes before pushing to a shared branch.
Keep local notes and generated builds out of commits.
