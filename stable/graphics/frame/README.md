# Drawing a frame

Use [canvas](canvas.dx) to draw on a grid and get rectangles in pixels.
The origin is the top left and each cell excludes its far edges.
Adjacent cells share an edge even when the viewport width is odd.

```dx
(import canvas)
(import rectangle)

(test "the right cell occupies the last four pixels"
  (let/* [
    (grid (canvas/create 2 1 7 3))
    (color (rectangle/rgba 255 0 0 255))
    (_ (canvas/fill grid 1 0 1 1 color))]
    (match (canvas/rectangles grid)
      ((:array {x 3 y 0 width 4 height 3 rgba fill}) (= fill color))
      (_ false))))
```

Use [rectangle/rgba](rectangle.dx) for straight RGBA with red in the low byte.
For the `dx:frame/scene@0.1.0` host interface, [batch/encode](batch.dx) writes the list to linear memory.

In a [separate project](../../../README.md#try-a-package) with the dependency name `frame`, import `frame/canvas` and `frame/rectangle`.
[Try a pinned dependency](https://github.com/dialect-x/app#use-frame-from-a-git-pin) in an application and rebuild it offline.

## Check a frame host

The [scene interface](wit/lib.wit) defines the rectangle order, channel layout and viewport bounds shared by guests and hosts.
Use the [calibration component](calibration.dx) to check the host before connecting an application.
With dX, wasm-tools and Wasmtime available, run these commands in this directory.

```sh
work=$(mktemp -d)
dx build --target calibration -o "$work/frame.wasm"
wasm-tools validate "$work/frame.wasm"
wasmtime run -W gc=y,function-references=y --invoke 'render(7, 3, 2)' "$work/frame.wasm"
```

The first three rectangles cover two red, two green and three blue columns.
A white rectangle with alpha 128 covers the blue band last.
The overlay moves from red through green to blue every three ticks.
Widths of one or two pixels skip empty rectangles.

To use the interface outside this collection, run `dx fetch --locked --unpack frame vendor/frame` in a project with a locked dependency named `frame` and an existing `vendor` directory.
The copy includes `wit/lib.wit`, the reference component and its tests.
A separate component can select the same world with `(world "dx:frame/scene@0.1.0" (path "vendor/frame/wit"))` in its manifest.
