# Shell formatting

Use `printf` to turn a format and literal text operands into a bounded byte array.
The library runs entirely in dX and needs no file or process grants.
It follows a byte-oriented subset of the [POSIX printf utility](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/printf.html).
It works with dX v0.58.0.

## Format a record

A field can contain bytes that do not form text.
Here the final escape adds a NUL after every record.
Backslashes in a `%s` operand stay literal.

```dx
(import printf)
(import std/array)
(import std/equal)

(test "two NUL-terminated sensor readings fit in 12 bytes"
  (match (printf/format "%s:%03d\\0" (array/literal _ "A" "7" "B" "32") 12)
    ((Ok {:bytes warnings (:array)})
      (equal/same bytes (byte-array/literal 65 58 48 48 55 0 66 58 48 51 50 0)))
    (_ false)))
```

The byte limit is inclusive.
Choose it to suit the receiving buffer.
A negative limit or a result that would exceed the limit returns `TooLarge` without partial bytes.
The format, input operands and warning list are separate from this output budget.

## Reuse a format

`try-compile` checks the full format and remembers how many arguments each pass consumes.
`render` starts a fresh output on every call.
Each returned array belongs to its caller.

```dx
(import printf)
(import std/array)
(import std/text)
(import std/utf8)

(test "the field order can change without reordering the arguments"
  (match (printf/try-compile "%2$s=%1$#x\\n")
    ((Ok template)
      (match (printf/render template (array/literal _ "15" "mask" "32" "size") 32)
        ((Ok {:bytes}) (match (utf8/decode bytes)
          ((Ok s) (text/= s "mask=0xf\nsize=0x20\n"))
          (_ false)))
        (_ false)))
    (_ false)))
```

Use sequential fields or numbered fields such as `%2$s` throughout one format.
After the highest numbered operand in a pass, numbering restarts at one for the remaining operands.
A missing operand acts like an empty string or zero.
A format that consumes no operands runs once.

| Directive | Meaning |
| --- | --- |
| `%%` | A literal percent sign |
| `%s` | UTF-8 bytes of the operand |
| `%c` | The first byte, or NUL for an empty operand |
| `%b` | Bytes with backslash escapes decoded |
| `%d`, `%i` | A signed 64-bit decimal integer |
| `%u`, `%o`, `%x`, `%X` | An unsigned 64-bit value in decimal, octal or hexadecimal |

The flags `-`, `+`, space, `0` and `#` control alignment, signs, padding and radix prefixes.
Field widths and precisions are decimal integers.
Sequential fields also accept `*` for a width or precision supplied in a separate operand.
A negative width aligns left and any negative precision leaves precision unspecified.
A dynamic width outside −2147483647 through 2147483647 or a dynamic precision above 2147483647 returns `TooLarge`.
String widths and precisions count bytes, even when that cuts through a multibyte character.
Floating-point conversions, length modifiers, locale-dependent formatting and `%n` are unsupported.

Formats recognize `\\`, `\a`, `\b`, `\e`, `\f`, `\n`, `\r`, `\t`, `\v`, one to three octal digits after a backslash and `\x` followed by one or two hex digits.
A `%b` operand also accepts `\0ddd` with up to three octal digits and `\c` to stop the entire result.
Decoding an escape never introduces a new directive.

## Report problems

`InvalidFormat` identifies a zero-based byte offset.
`InvalidText` identifies the one-based operand and its zero-based UTF-16 offset.
Operand zero denotes the format.
Use `printf/describe` for the diagnostic.

Integer operands accept an optional sign and decimal, octal (`0`), hexadecimal (`0x`) or binary (`0b`) notation.
An initial single or double quote uses the next UTF-8 byte as the value.
A malformed number contributes the prefix that could be read.
An overflow contributes the nearest endpoint.
Both cases record warnings and rendering continues.
Call `printf/warning` on each warning for a message.

```dx
(import printf)
(import std/array)
(import std/equal)

(test "a bad operand preserves both its prefix and the next field"
  (match (printf/format "%d " (array/literal _ "4x" "8") 4)
    ((Ok {:bytes warnings (:array (InvalidNumber 1))})
      (equal/same bytes (byte-array/literal 52 32 56 32)))
    (_ false)))
```
