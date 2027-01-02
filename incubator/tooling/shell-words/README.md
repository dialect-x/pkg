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

## Preview a pipeline

Build the same `process/Stage` values you pass to `process/pipeline-stages`.
Use `pipeline/preview` to display the commands in a POSIX shell at the intended working directory.

```dx
(import pipeline)
(import std/array)
(import std/process)

(test "a report uses one environment setting and two file actions"
  (let/* [
    (sort (new process/Stage {
      argv (array/literal _ "/usr/bin/sort")
      env (array/literal _ (variant _ Set "LC_ALL" "C"))
      streams (array/literal _ (variant _ Read (variant _ Stdin) "names.txt"))}))
    (uniq (new process/Stage {
      argv (array/literal _ "/usr/bin/uniq")
      streams (array/literal _ (variant _ Write (variant _ Stdout) "report file"))}))]
    (match (pipeline/preview (array/literal _ sort uniq))
      ((Ok "LC_ALL='C' '/usr/bin/sort' <'names.txt' | '/usr/bin/uniq' 1>'report file'") true)
      (_ false))))
```

Each stage needs an absolute executable.
A `Set` becomes a quoted assignment prefix.
File input uses stdin and output can replace or append to stdout or stderr.
A `Duplicate` between stdout and stderr keeps the target first.
Actions stay in order, so `2>&1 1>'out'` and `1>'out' 2>&1` have different effects.

The preview omits the working directory, program grants and inherited environment.
A shell uses its own environment and file access when running the text.
In particular, a shell can follow symlinks that the dX host rejects.
Review file names, values and terminal control characters before displaying, copying or executing the text.
Keep using the original stages for execution in dX.

### Pipeline errors

The optional `:limit` counts UTF-16 units across the entire pipeline, including spaces, assignments, pipes and redirects.
The default is 2,147,483,647.
An error discards the entire preview.
Stage, item and offset indices start at zero.

| Error | Meaning |
| --- | --- |
| `InvalidLimit` or `Empty` | The budget is negative or the pipeline has no stages. |
| `TooLong stage` | Adding text for this stage exceeds the budget. |
| `Program stage` | The argument vector lacks an absolute program name. |
| `Name stage edit` | An assignment name needs an ASCII letter or underscore first and letters, digits or underscores thereafter. |
| `Unset stage edit` | An assignment prefix cannot remove a variable from just one command. |
| `Stream stage action` | The descriptor combination is outside the supported stream actions. |
| `File stage action` | A path is empty, absolute, contains a `..` component or ends in a slash or a `.` component. |
| `Nul stage field offset` or `InvalidText stage field offset` | The word contains NUL or an unpaired surrogate. |

A field is `Argument index` for an argv item, `Value index` for an environment edit or `Path index` for a stream action.

Tested with [dX at eb95c3f](https://github.com/dialect-x/dx/commit/eb95c3fb738d204e532fce61b89192608965b39bf2f64a4f5cb37dcb95395b8f).
