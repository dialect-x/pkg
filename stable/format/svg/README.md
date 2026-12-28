# SVG

[SVG](svg.dx) writes a complete static image from an array of `graphics/frame` rectangles.
It works in a command-line program without a UI package.

```dx
(import svg)
(import pixels/rectangle :as r)
(import std/array)
(import std/text)

(test "the label is escaped and the fill is clipped"
  (let fills (array/literal _ (new r/T -5 0 25 10 (r/rgba 9 105 218 255)))
    (match (svg/render "A & B" 30 10 fills)
      ((Some data) (and (text/contains data "<title>A &amp; B</title>")
        (text/contains data "width=\"20\" height=\"10\" fill=\"#0969DA\"")))
      (_ false))))
```

The local prefix `pixels` in this example names the frame package.
The `svg/Rect` alias accepts the same values.
Each fill stores x, y, width, height and straight RGBA with red in the low byte.
Render them from back to front.
Empty and transparent fills are omitted.
A nonpositive image width or height returns `None`.
The title is plain text.
The writer replaces characters forbidden in XML and escapes markup.

From the package collection root use `dx test --workspace . stable/format/svg` and `dx test --workspace . --markdown stable/format/svg`.
