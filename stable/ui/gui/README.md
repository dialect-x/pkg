# GUI

Write a dX program once, test it without a display and run it in a browser or a Linux GTK window.
The host provides native controls, keyboard and pointer input, text composition and drawing.
The program owns the model and decides what each action means.

## Run a first app

Use the current [dX release](https://github.com/dialect-x/dx), Git, Bash, GNU coreutils, tar and Python 3.
This version was tested with dX v0.18.0 on Linux.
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
The initial fetch and a fresh setup need Git access to the collection.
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

Use `view/editor` for editable text or `view/reader` for text people can select and copy.
Both preserve native selection on a retained key and display line breaks as LF.
Give a new document its own key, even when the new text is identical.
The reader takes no edit callback.
A dialog can use its default Escape handling.
A reader first drawn behind a dialog receives its requested selection when the dialog closes.
Opening and closing another dialog preserves the user’s selection unless the page requests a new range or changes `focus-id`.
The dialog callback receives the available width and height independently of a scrolling page.

## Use the dX library directly

Grant [GUI](lib.dx) to a client that needs to compose a complete program.
The other libraries it uses come from the same commit.
The import prefix is your choice.
The following example creates a separate project beside the package checkout.

```sh
mkdir readings
cd readings
revision=$(git -C ../pkg rev-parse HEAD)
cat >lib.dx <<EOF
(library "readings"
  (depend screen (git "../pkg" "$revision" "stable/ui/gui")))
EOF
dx fetch
```

The client can now import `screen/view` or `screen/program`.
Run `dx deps --json` to inspect the resolved libraries.
Commit the manifest and lock together and use `dx fetch --locked` in a fresh checkout.
The lock includes the transitive dependencies.
For example, GUI uses Scene, which uses Frame.
Updating a local checkout of the collection leaves the locked client at its existing commit.
Add a direct grant for any other package whose modules you import.
Use the generator when you need the browser or desktop host.

## Try a headless operation

The following example uses local module names.
In the `readings` client change the two imports to `screen/view` and `screen/layout`, keeping the aliases.

```dx
(import view :as v)
(import layout :as l)

(test "an enabled button delivers its message"
  (match (v/arrange (v/button 3 "Open" 17) (new l/Rect 0 0 120 40))
    ((Ok frame)
      (match (v/dispatch frame 3 (variant v/Event Activate))
        ((Some 17) true)
        (_ false)))
    (_ false)))

(test "a reader accepts Escape but leaves the displayed text unchanged"
  (match (v/arrange (v/reader 4 "Location" "Strand\nLondon" :escape 18) (new l/Rect 0 0 240 96))
    ((Ok frame)
      (match (v/dispatch frame 4 (variant v/Event Edit "draft"))
        ((None)
          (match (v/dispatch frame 4 (variant v/Event Escape))
            ((Some 18) true)
            (_ false)))
        (_ false)))
    (_ false)))
```

From the package collection root use the following commands.

```sh
dx test --workspace . stable/ui/gui
dx test --workspace . --markdown stable/ui/gui
```

## Build a larger program

- [Layout](layout.dx), [panes](../components/pane.dx) and [tabs](../components/tabs.dx) share the same logical bounds for drawing, hit testing and focus.
- [List boxes](../components/listbox.dx) request the visible rows of a collection.
- [Grids](../components/grid.dx) request the visible rows and columns. Use `view/grid` for a read-only table with fixed headings and a single keyboard stop.
- [Text](../editing/prose.dx) and [Find](../editing/find.dx) provide previews, change ranges and bounded literal replacements.
- [Commands](../components/command.dx) bind keyboard shortcuts to visible actions.
- [Scenes](../scene/scene.dx), [canvas input](../scene/canvas.dx), [playback](../scene/timeline.dx) and [SVG](../../format/svg/svg.dx) support interactive drawings.
- [History](../runtime/history.dx) retains committed values for Undo and Redo.
- [Document](../runtime/document.dx) serializes conditional writes when a host grants a document.
  The generated apps start without a storage grant.

The original files published in the dX package collection are under CC0 1.0.
The compiler, browser and system libraries are separate dependencies.
