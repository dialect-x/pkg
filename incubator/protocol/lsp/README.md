# Language Server Protocol

Use `document` to maintain a versioned text buffer, `edit` to prepare replacements, `completion` to replace a word and insert an import, `inlay-hint` to label arguments, `navigation` to group call sites, `signature` to highlight a parameter and `diagnostic` to publish project errors.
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

## Prepare a document edit

Pass `edit/changes` a snapshot and an array of half-open UTF-16 spans to build a [TextDocumentEdit](https://github.com/microsoft/language-server-protocol/blob/gh-pages/_specifications/lsp/3.17/types/textDocumentEdit.md).
All spans refer to the same original text.
The result keeps the input order even when edits arrive out of order.
At one offset, list insertions in their desired order before any replacement or deletion.
This follows the [LSP ordering rules](https://github.com/microsoft/language-server-protocol/blob/gh-pages/_specifications/lsp/3.17/types/textEditArray.md).

The document keeps its open version by default.
For a closed document read from disk, pass `:open false` to send an explicit null version.
Use the last field of `edit/Span` to name a change annotation or pass `(variant _ None)` to omit the field.
Only send annotated edits when the client supports them and include each referenced annotation in the workspace edit.

```dx
(import document)
(import edit)
(import std/array)

(test "rename both uses without shifting the second range"
  (let/* [
    (file (document/open (new document/Item "untitled:bill" "plain" 7 "cost + cost")))
    (first (new edit/Span 0 4 "charge" (variant _ None)))
    (second (new edit/Span 7 11 "charge" (variant _ None)))]
    (match (edit/changes file (array/literal _ first second))
      ((Ok {textDocument {version (Some 7)} edits (:array
        {range {start {character 0} end {character 4}}}
        {range {start {character 7} end {character 11}}})}) true)
      (_ false))))
```

`InvalidRange` identifies a reversed range, an out-of-bounds offset or a split surrogate pair or CRLF.
`Overlap` identifies a conflicting span after ordering by start.
Both report the zero-based index in the caller's array.
Prepare all documents successfully before sending the workspace edit.

## Complete a call and add an import

Use `completion/item` to build one [completion item](https://github.com/microsoft/language-server-protocol/blob/gh-pages/_specifications/lsp/3.17/language/completion.md) for a plain-text replacement.
Pass the cursor and every edit as UTF-16 offsets into one snapshot.
The main edit must cover the cursor on a single line.
An insertion can start and end at the cursor.
Additional edits such as an import can change other lines.
Use distinct starting positions, keep edits disjoint and omit change annotations.

```dx
(import completion)
(import document)
(import edit)
(import std/array)

(test "choose a function and add its import"
  (let/* [
    (file (document/open (new document/Item "untitled:menu" "dx" 2 "(menu/pr 5)")))
    (name (new edit/Span 6 8 "price" (variant _ None)))
    (add (new edit/Span 0 0 "(import menu)\n\n" (variant _ None)))]
    (match (completion/item file 8 "price" name :additional (array/literal _ add) :description "menu")
      ((Ok {textEdit {newText "price"} additionalTextEdits (Some (:array {newText "(import menu)\n\n"}))}) true)
      (_ false))))
```

Pass `:detail` for a signature and `:documentation` for the description shown on selection.
Use `:description` for a provider name when the client supports label details.
Encode the result with `json/write`.
The item omits `additionalTextEdits` when the replacement stands alone.

## Report calls

Resolve the target of each invocation in your language implementation first.
For incoming calls, send `navigation/incoming` a `navigation/Site` for each caller and its call range.
For outgoing calls, give `navigation/outgoing` the callee and the same range in the caller.
Both preserve encounter order and group by URI and the start of the declaration’s name.
Use `json/of` for the response body and `std/jsonrpc` for the envelope.

## Show the active parameter

Resolve the call in your language first.
Build a `signature/Candidate` for each overload with its complete label, parameter spans and optional plain text documentation.
Offsets measure UTF-16 code units in the displayed label.
An invalid span in any candidate rejects the whole reply.
Use `signature/help` with a zero-based active overload and omit `:parameter` when there is no active parameter.
Serialize the result with `json/write` for [signature help](https://microsoft.github.io/language-server-protocol/specifications/lsp/3.17/specification/#textDocument_signatureHelp).

Use `:offsets true` only when the client advertises `textDocument.signatureHelp.signatureInformation.parameterInformation.labelOffsetSupport`.
Otherwise the server sends the exact parameter text.
For example, the offsets below distinguish the second `n` from the first.

```dx
(import signature)
(import std/array)

(test "highlight the second argument"
  (let/* [
    (params (array/literal _
      (new signature/Span 4 5 (variant _ None))
      (new signature/Span 7 8 (variant _ Some "Upper bound."))))
    (item (new signature/Candidate "max(n, n)" params (variant _ Some "Chooses the larger value.")))]
    (match (signature/help (array/literal _ item) :parameter 1 :offsets true)
      ((Ok {activeSignature 0 activeParameter (Some 1)}) true)
      (_ false))))
```

## Name a positional argument

Use `inlay-hint/parameters` to prepare [inlay hints](https://github.com/microsoft/language-server-protocol/blob/gh-pages/_specifications/lsp/3.17/language/inlayHint.md) for a checked document.
Give each hint the absolute UTF-16 offset of the value, a nonempty display label and an optional insertion.
The insertion includes any spacing required by the language.
Pass `(variant _ None)` for a label that only explains a value.
The result preserves input order and `json/write` omits `textEdits` on display-only hints.

Use the parameter selected by the checker.
Counting arguments gives the wrong answer when a caller skips a default or supplies names out of order.
Recompute the hints if the document or a declaration changes before you send the reply.
An empty label, an empty insertion or an offset inside a surrogate pair or CRLF rejects the batch with the zero-based index of the invalid input.

```dx
(import document)
(import inlay-hint)
(import std/array)

(test "offer a label before the limit"
  (let/* [
    (file (document/open (new document/Item "untitled:sample" "sample" 4 "take(items, 12)")))
    (limit (new inlay-hint/Parameter 12 "limit:" (variant _ Some "limit = ")))]
    (match (inlay-hint/parameters file (array/literal _ limit))
      ((Ok (:array {position {line 0 character 12} textEdits (Some (:array {newText "limit = "}))})) true)
      (_ false))))
```

## Publish project diagnostics

Two checks can report the same error in a shared module.
Keep a `diagnostic/Finding` for each check with its entry identifier, the target URI and the diagnostic.
Call `diagnostic/group` to prepare one `textDocument/publishDiagnostics` notification per target.
It preserves first-seen order and merges diagnostics with identical compact JSON at the same URI.

When inputs change, pass the original findings and the affected entry identifiers to `diagnostic/withdraw`.
Send only the returned reports and discard the removed entries from your saved findings.
An empty diagnostics array clears the last error for a document.
An empty array of reports leaves the editor unchanged.

```dx
(import diagnostic)
(import document)
(import std/array)

(test "keep a shared error while another caller still reports it"
  (let/* [
    (span (new document/Range (new document/Position 0 2) (new document/Position 0 6)))
    (error (diagnostic/create span "Unknown name"))
    (items (array/literal _
      (new diagnostic/Finding "cart" "file:///price.dx" error)
      (new diagnostic/Finding "order" "file:///price.dx" error)))]
    (and
      (match (diagnostic/group items) ((Ok (:array {diagnostics (:array _)})) true) (_ false))
      (match (diagnostic/withdraw items (array/literal _ "cart")) ((Ok (:array)) true) (_ false))
      (match (diagnostic/withdraw items (array/literal _ "cart" "order"))
        ((Ok (:array {uri "file:///price.dx" diagnostics (:array)})) true)
        (_ false)))))
```
