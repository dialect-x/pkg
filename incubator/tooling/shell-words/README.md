# Shell words

Use `word/join` when a tool needs to print a command for a person to copy into a POSIX shell.
Pass each argument separately, including the command name.
Use `word/quote` to render a single value in a position where a complete word belongs.

```dx
(import word)
(import std/array)

(test "a preview keeps spaces, empty arguments and literal dollar signs"
  (match (word/join (array/literal _ "printf" "%s" "a b" "" "$HOME"))
    ((Ok "'printf' '%s' 'a b' '' '$HOME'") true)
    (_ false)))

(test "a single quote stays part of the word"
  (match (word/quote "it's")
    ((Ok "'it'\\''s'") true)
    (_ false)))
```

## Output

Every word is single-quoted, including words that look like assignments or reserved names.
An apostrophe closes the current quote, inserts a backslash-escaped apostrophe and opens the next quote.
A single space separates successive words.
An empty argument list produces empty text.
One empty argument produces `''`.
Newlines and other control characters remain literal, so one command may take several lines.

For execution through `std/process`, pass the original argument vector directly.
Use this package only when the output itself needs to be shell text.
Insert the result in an unquoted word position.
Quoting preserves argument boundaries.
It cannot choose a trusted program, validate its options or hide a sensitive value in a log.

## Errors and limits

Both operations accept an optional inclusive `:limit` in UTF-16 code units.
The default is 2,147,483,647.
The budget includes spaces, enclosing quotes and escapes.
An error returns no partial command.

| Error | Meaning |
| --- | --- |
| `InvalidLimit` | The limit is negative. |
| `TooLong index` | The word at this index would exceed the remaining budget. |
| `Nul index offset` | An argument contains NUL, which cannot appear in a Unix argument. |
| `InvalidText index offset` | An argument contains an unpaired surrogate. |

Indices and UTF-16 offsets start at zero.
For `word/quote`, the index is always zero.

Tested with [dX v0.55.0](https://github.com/dialect-x/dx/releases/tag/v0.55.0).
