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
[Rebuild Dusk Ferry with a Git pin](https://github.com/dialect-x/app#use-frame-from-a-git-pin) to transfer just this library to a second workspace and compare the two builds offline.
