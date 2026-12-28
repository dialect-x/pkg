# Color

Use [color](color.dx) to parse, adjust and format opaque RGB values or compare their contrast.
The package uses only the dX standard library.

```dx
(import color)
(import std/text)

(test "choose a blue swatch and adjust only the green channel"
  (match (color/parse "#0050b3")
    ((Some value)
      (let updated (color/replace value (variant color/Channel Green) 96)
        (and (text/= (color/hex updated) "#0060B3")
          (= (color/level updated (variant color/Channel Blue)) 179))))
    (_ false)))
```

The parser accepts six hexadecimal digits, an optional leading `#` and surrounding whitespace.
Channel replacement clamps the new level to 0 through 255.
`color/contrast` compares two opaque sRGB colors after converting their components to linear light.
Composite transparent colors over the intended background before measuring contrast.

Run `dx test color.test.dx README.md` in this directory.
