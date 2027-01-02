# Terminal input

Use these two independent helpers for a prompt or line-oriented command interface.
The application reads and writes the terminal, chooses its commands and decides when to collect or submit input.

## Collect a draft

Start a fresh draft with `begin`.
Each line costs its UTF-16 length plus one unit, including the final line.
Even an empty line needs space, so the limit also bounds the number of stored lines.
`finish` joins the accepted text with LF and returns to idle.
`discard` clears the draft without returning the text.

```dx
(import draft)
(import std/text)

(test "two lines use the full budget"
  (let input (draft/create 14)
    (do (draft/begin input)
      (and (match (draft/push input "hello") ((Ok _) true) (_ false))
        (match (draft/push input "/cancel") ((Ok _) true) (_ false))
        (text/= (draft/finish input) "hello\n/cancel")
        (! (draft/writing input))))))
```

All lines are literal.
An application using an end marker checks it before calling `push`.
Pushing while idle returns `Idle`.
Exceeding the budget discards the entire draft and returns `Full`.
Call `begin` to try again.

## Complete a command

Pass the menu and the prefix typed so far to `completion/commands`.
A menu has one entry per LF-delimited row.
A name must start with a single slash in the first column and ends at a space, tab, CR or the end of the row.
A leading double slash escapes a line.
Matching is case-sensitive and keeps menu order and duplicates.
The caller supplies every name, including any help command.

```dx
(import completion)
(import std/array)
(import std/equal)
(import std/text)

(test "only the visible command names match"
  (equal/same
    (completion/commands "/list entries\n//literal\n/find /log\n/load file" "/l")
    (array/literal text/T "/list" "/load")))
```

## Show matching help

Use `completion/rows` with the same prefix to include arguments and descriptions.
Each match is the original row without its LF delimiter.
Tabs, trailing spaces and any CR remain in the row.
The caller controls how to display this text.

## Offer distinct choices

Use `completion/choices` for names or arguments that share a literal prefix.
It keeps the first appearance of each match, including names with spaces.
The optional `accept` predicate filters matches before they count against the limit.
For example, one client can display a filename with spaces and another can allow only a single word.

```dx
(import completion)
(import std/array)
(import std/text)

(test "choose one word without changing the offered names"
  (let names (array/literal _ "café notes" "café" "café")
    (and
      (match (completion/choices names "ca" 1)
        ((None) true) (_ false))
      (match (completion/choices names "ca" 1 :accept (lambda [s] (! (text/contains s " "))))
        ((Some (:array "café")) true) (_ false)))))
```

`Some` holds the entire list, which can be empty.
A negative limit or a distinct match over the limit returns `None`.
In that case leave the input unchanged.
A partial list could make a prefix look unique.
The caller decides which values can be inserted and how to quote them.

## Extend a prefix

Use `completion/extension` with the complete list of matches and the text already typed.
Insert its result at the cursor.
For example, a project picker can offer a shared directory before the user selects a particular file.

```dx
(import completion)
(import std/array)
(import std/text)

(test "insert the rest of the shared directory"
  (let files (array/literal _ "docs/index" "docs/guide" "lib/read")
    (match (completion/choices files "do" 10)
      ((Some matches) (text/= (completion/extension matches "do") "cs/"))
      ((None) false))))
```

The inserted text ends at a grapheme boundary in every choice.
For example, `a👩‍💻` and `a👩‍🔬` extend an empty prefix only to `a`.
Matching uses the original text and preserves case, whitespace and combining marks.
The result is empty if no choice remains, any choice lacks the prefix, any input contains malformed UTF-16 or the shared part ends at or before the cursor.
Filter any characters your prompt cannot display before offering the choices.

## Match names and help together

```dx
(import completion)
(import std/array)
(import std/equal)
(import std/text)

(test "help descriptions follow the same matches as Tab"
  (let menu "/find PATH   search\n//find   send literally\n/file   open\n/quit   leave"
    (and
      (equal/same (completion/commands menu "/fi")
        (array/literal text/T "/find" "/file"))
      (equal/same (completion/rows menu "/fi")
        (array/literal text/T "/find PATH   search" "/file   open")))))
```
