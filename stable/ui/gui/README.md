# GUI

Write a dX program once, test it without a display and run it in a browser or a Linux GTK window.
The host provides native controls, keyboard and pointer input, text composition and drawing.
The program owns the model and decides what each action means.

## Run a first app

Put the [dX launcher](https://github.com/dialect-x/dx) you want to use on `PATH` with Git, Bash, GNU coreutils, tar and Python 3.
The generator and launcher were tested with dX v0.17.0 on Linux using Bash 3.2 and 5.
Use a browser with WebAssembly GC support.
The desktop launcher needs GJS with WebAssembly GC support and GTK 4.

From a new working directory, run the following commands.

```sh
git clone https://github.com/dialect-x/pkg.git
bash pkg/stable/ui/gui/tools/new-app.sh sign
cd sign
bash app.sh web
```

Open [the local app](http://127.0.0.1:8081/).
Toggle **Do not disturb** to change the studio sign from Free to Busy.
Press Ctrl+C in the terminal to stop the server.
Use `PORT=8082 bash app.sh web` to choose another port.

The same project supports these commands.

| Command | Result |
|---|---|
| `bash app.sh check` | Check the program and run its tests without a display. |
| `bash app.sh build` | Build a static site in `build/`. |
| `bash app.sh gtk` | Build and open a desktop window. |
| `bash app.sh setup` | Reinstall the locked dependencies and host files in a clean checkout. |

Keep the six generated files in version control, including `dx.lock` and `.gitignore`.
Keep the package collection at the relative path recorded in `lib.dx` for setup.
The generator records the package directory from the checkout, so the same templates work under a different channel or at a repository root.
The initial fetch and a fresh setup need Git access to the collection and the Layout revision.
After setup, checking, building and running use the installed files.

## Choose a starting point

The generator takes a new destination and an optional template name.
Run `bash pkg/stable/ui/gui/tools/new-app.sh writing editor` beside the package checkout to try the editor.
Type a paragraph, choose **Keep**, edit the paragraph and choose **Changes**.
The editor selects the changed span.
The checkpoint lasts until the window closes.

| Template | What to try |
|---|---|
| `starter` | Toggle a preference and inspect the resulting label. |
| `contrast` | Swap foreground and background colors. |
| `blend` | Combine sliders and color presets. |
| `palette` | Review a change in a modal dialog. |
| `editor` | Edit multiple lines, select changes and export a copy. |

Edit `main.dx` and run `bash app.sh check` after a change.
The entry point `program` creates a fresh instance for each mount.
Use [program](program.dx) to pair an initial model with update and view functions.
Build a tree of [controls](view.dx) with stable keys.
Use `view/map` to embed a child that has its own messages.
Use [host](host.dx) to send events to the same program in `main.test.dx`.

## Use the dX library directly

For code that only needs the dX modules, grant GUI and its [Layout dependency](lib.dx) in the client manifest.
The import prefix is your choice.
The following example creates a separate project beside the package checkout.

```sh
mkdir readings
cd readings
revision=$(git -C ../pkg rev-parse HEAD)
cat >lib.dx <<EOF
(library "readings"
  (depend screen (git "https://github.com/dialect-x/pkg.git" "$revision" "stable/ui/gui"))
  (depend ui (git "https://github.com/dialect-x/pkg.git" "a8cb7a260794f4b4ff5f73a49b34f88fa9ff0df469868c7f29ce4dfb05c9b04c" "stable/graphics/layout")))
EOF
dx fetch
```

The client can now import `screen/find` or `screen/view`.
Run `dx deps --json` to inspect the resolved libraries.
Commit the manifest and lock together and use `dx fetch --locked` in a fresh checkout.
The generated application also installs browser and GTK source files from the same commit.
Use the generator when you need those hosts.

## Try a headless operation

The following test uses the local namespace inside this package.
In the `readings` client change the first import to `(import screen/find)`.
The offsets are measured in UTF-16 code units.

```dx
(import find)
(import std/text)

(test "a literal replacement selects the new text"
  (let search (find/next (find/open "x🌱x" "🌱"))
    (match (find/replace search (variant find/Scope Current) "ok" 4)
      ((Some r)
        (and (text/= (get r value) "xokx") (= (get (get r after) start) 1) (= (get (get r after) end) 3)))
      (_ false))))
```

To run this example and the package tests from the root of the package collection, use the following commands.

```sh
dx fetch --locked stable/ui/gui
dx test stable/ui/gui
dx test --markdown stable/ui/gui
```

## Build a larger program

- [Layout](layout.dx), [panes](pane.dx) and [tabs](tabs.dx) share the same logical bounds for drawing, hit testing and focus.
- [List boxes](listbox.dx) request the visible rows of a collection.
- [Text](prose.dx) and [Find](find.dx) provide previews, change ranges and bounded literal replacements.
- [Commands](command.dx) bind keyboard shortcuts to visible actions.
- [Scenes](scene.dx), [canvas input](canvas.dx), [playback](timeline.dx) and [SVG](svg.dx) support interactive drawings.
- [History](history.dx) retains committed values for Undo and Redo.
- [Document](document.dx) serializes conditional writes when a host grants a document.
  The generated apps start without a storage grant.

The original files published in the dX package collection are under CC0 1.0.
The compiler, browser and system libraries are separate dependencies.
