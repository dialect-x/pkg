# Language Server Protocol

Use `document` to maintain a versioned text buffer and `navigation` to group call sites.
These modules use [LSP positions](https://microsoft.github.io/language-server-protocol/specifications/lsp/3.17/specification/#position) with zero-based lines and UTF-16 code units.
They work with the [collection toolchain](../../../README.md#find-a-package) and need no editor or host imports.

## Apply changes in order

Decode the `params` of `textDocument/didChange` as `document/Changes` using `json/decode`.
Each edit applies to the result of the preceding edit.
An omitted range replaces all the text.
The URI must match and the version must increase.
The strict range check rejects positions inside surrogate pairs, inside CRLF or outside a line.
Keep the old snapshot until the full notification succeeds.

```dx
(import document)
(import std/array)
(import std/option)
(import std/text)

(test "edit a word after an emoji"
  (let/* [
    (uri "untitled:demo")
    (initial (document/open (new document/Item uri "plain" 1 "😀cat")))
    (span (new document/Range (new document/Position 0 2) (new document/Position 0 5)))
    (edit (new document/Change (variant _ Some span) (variant _ None) "dog"))
    (change (new document/Changes (new document/Versioned uri 4) (array/literal _ edit)))]
    (match (document/update initial change)
      ((Ok next) (text/= (get (document/item next) text) "😀dog"))
      (_ false))))
```

## Report calls

Resolve the target of each invocation in your language implementation first.
For incoming calls, send `navigation/incoming` a `navigation/Site` for each caller and its call range.
For outgoing calls, give `navigation/outgoing` the callee and the same range in the caller.
Both preserve encounter order and group by URI and the start of the declaration’s name.
Use `json/of` for the response body and `std/jsonrpc` for the envelope.
