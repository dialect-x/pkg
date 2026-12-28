# Native host

The Linux desktop host renders dX programs with GJS and GTK 4.
Use a GJS build with WebAssembly GC support.
In a generated GUI project, run `bash app.sh gtk` to build the module and open the desktop window.

[Window](window.js) manages the lifetime of a program.
[Controls](controls.js) maps controls to GTK widgets.
[Editor](editor.js) handles selection and text composition.
[Scene](scene.js) draws the clipped shapes from the program.

Install the [shared program interface](../web/program.js) and matching build tools with the host.
The generator does this automatically.
Run `bash app.sh setup` in a fresh checkout to restore those files from the locked commit.
