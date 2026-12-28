# Web host

The browser host renders dX programs as HTML controls and canvas drawings.
It handles keyboard input, focus, selection, text composition, pointer capture and optional gamepad input.
The program owns its model and decides when to request another frame.

Use the GUI project generator and run `bash app.sh web` in the generated app.
The browser needs WebAssembly GC support.
Run `bash app.sh build` to create the static site in `build/`.

[Program](program.js) implements the common interface to the compiled module.
The [GTK host](../native/README.md) shares this interface.
[Host files](host-files.txt) lists the sources installed with a generated project.
Paths are relative to the installed host directory.
Keep the build tools, host sources and dX packages at the same commit.

The browser and GTK hosts share [focus handling](commands.js).
From the collection root, run `node --test stable/ui/web/commands.test.mjs` to check how retained controls handle focus and text selection across dialogs.
