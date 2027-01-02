# UI packages

Choose the smallest library that owns the operation you need.
Each link below leads to its source, tests and a runnable example.
A [search for the `ui` subject](../../README.md#search-across-subjects) also finds Color and SVG outside this directory.

| Task | Directory under `stable/` | Modules |
| --- | --- | --- |
| React to changed inputs in a program or CLI | [ui/incremental](incremental) | graph |
| Update a model, store history and schedule work | [ui/runtime](runtime) | runtime, effect, history, document |
| Browse a list or table, change values and handle commands | [ui/components](components) | listbox, grid, slider, scrub, tabs, pane, command, controller |
| Search, fill a [text template](editing#fill-named-fields-in-a-text-template), move lines or compare edits | [ui/editing](editing) | prose, form, line-edit, find, terms, choice, diff |
| Play back a drawing and identify the layer under a pointer | [ui/scene](scene) | scene, canvas, timeline |
| Compose a program and arrange controls | [ui/gui](gui) | program, view, layout, navigation, input, host |
| Compute contrast and convert RGB values | [graphics/color](../graphics/color) | color |
| Write a drawing to an image | [format/svg](../format/svg) | svg |

[Web](web) and [native](native) provide the browser and Linux GTK hosts.
The [app generator](gui#run-a-first-app) installs their sources with the matching build tools.
A library-only program needs neither host.

## Use two packages together

A scene can produce [frame](../graphics/frame) rectangles for the SVG writer.
Both libraries agree on the type because their manifests refer to the same directory in one commit.

Clone [the package collection](https://github.com/dialect-x/pkg) as `pkg`.
From the parent directory, use the following commands with [the collection toolchain](../../README.md#find-a-package).

```sh
mkdir print
cd print
revision=$(git -C ../pkg rev-parse HEAD)
cat >lib.dx <<EOF
(library "print"
  (depend drawing (git "../pkg" "$revision" "stable/ui/scene"))
  (depend image (git "../pkg" "$revision" "stable/format/svg")))
EOF
dx fetch
```

Save the following code as `sample.test.dx`.

```lisp
(import drawing/scene)
(import image/svg)
(import std/array)
(import std/text)

(test "a clipped layer becomes an SVG rectangle"
  (let shapes (array/literal _ (scene/rect 2 4 3 10 5 0x6034a1))
    (match (scene/frame 9 8 shapes)
      ((Some fills)
        (match (svg/render "Run" 9 8 fills)
          ((Some data) (text/contains data "width=\"5\" height=\"5\" fill=\"#6034A1\""))
          (_ false)))
      (_ false))))
```

Run `dx test sample.test.dx`.
Use `dx deps --json` to see the shared libraries.
Commit `lib.dx` and `dx.lock` together.
A fresh checkout can use `dx fetch --locked` with the collection at the same relative path.
You can also use `https://github.com/dialect-x/pkg.git` in both grants.

## Move from the original GUI package

An existing Git pin keeps the old modules and hosts.
To move a generated project, create a sibling project with the new generator.
Keep your application files and compare the two projects' manifests, launcher and imports.
Regenerate the lock with `dx fetch`, then run `bash app.sh setup` and `bash app.sh check`.

- Keep imports such as `gui/view` and `gui/program`.
- Use the module table to add direct grants for the other modules you import.
  For example, `gui/slider` becomes `components/slider` when you grant `ui/components` as `components`.
- For SVG, pass the sampled pieces through `scene/frame` before calling `svg/render`.
  Code that already has frame rectangles can pass them directly.
- A GUI client no longer needs a direct Layout grant unless it imports Layout itself.
  Use the same repository and commit wherever selected packages share dependencies.

For a new project start with the [GUI guide](gui).
Use the [collection test commands](../../README.md#test-the-collection) when working from source.
