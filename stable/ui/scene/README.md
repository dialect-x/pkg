# Scene

[Scene](scene.dx) clips colored rectangles and keeps their layer keys for pointer and keyboard input.
It works without a window or a running event loop.

```dx
(import scene)
(import std/array)

(test "the topmost layer receives a hit inside the overlap"
  (let shapes (array/literal _
    (scene/rect 2 0 0 60 40 0xf6f8fa)
    (scene/rect 7 20 10 60 30 0x0969da))
    (match (scene/prepare 60 40 shapes 2)
      ((Some view)
        (and (= (scene/hit view 19 10) 2)
          (= (scene/hit view 20 10) 7)
          (= (scene/hit view 60 10) -1)
          (= (scene/next view) 7)))
      (_ false))))
```

Supply shapes from back to front and use nonnegative keys.
Several shapes can belong to the same layer.
Transparent and clipped-away shapes receive no hits.
The right and bottom edges are exclusive.
A viewport must measure 1 through 16,384 pixels per axis.
A scene accepts up to 3,276 shapes.

Use `scene/frame` to obtain the clipped rectangles as `graphics/frame` values for an image exporter.
The values omit layer keys and selection.
[Canvas](canvas.dx) converts between a source grid and display pixels.
[Timeline](timeline.dx) advances a frame counter in milliseconds with loop, bounce and single-play modes.

From the package collection root use `dx test --workspace . stable/ui/scene` and `dx test --workspace . --markdown stable/ui/scene`.
