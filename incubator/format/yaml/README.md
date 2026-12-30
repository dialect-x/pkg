# YAML configuration

Read one configuration document with `config/read`.
It returns a `std/json` value so you can use the same typed decoder for YAML and JSON settings.
The reader works entirely in memory and requires no host access.

## Decode settings

```dx
(import config)
(import std/json)
(import std/text)

(struct Settings [(host text/T) (port i32/T) (enabled bool/T)] :derive [json/Decode])

(test "read server settings"
  (match (config/read "host: localhost\nport: 8080\nenabled: true\n")
    ((Ok value)
      (match ((json/decode Settings) value)
        ((Ok {host "localhost" port 8080 enabled true}) true)
        (_ false)))
    (_ false)))
```

## Read several documents

Use `config/documents` to read a [stream of configuration documents](https://yaml.org/spec/1.2.2/#92-streams) from one text value.
Each call to `iter/next` returns the next parsed value, the first error or `None`.
After an error the iterator stays exhausted.
Error positions count from the start of the input.

```dx
(import config)
(import std/iter)
(import std/option)

(test "read two documents before a duplicate key in the third"
  (let docs (config/documents "--- true\n--- 42\n...\nx: 1\nx: 2")
    (and
      (match (iter/next docs) ((Some (Ok (Bool true))) true) (_ false))
      (match (iter/next docs) ((Some (Ok (Number "42"))) true) (_ false))
      (match (iter/next docs) ((Some (Err {line 5 column 1 kind (DuplicateKey "x")})) true) (_ false))
      (option/is-none (iter/next docs)))))
```

Start a document with `---` or end the previous one with `...`.
Put each marker at the start of a line.
After `---` and a space or tab, you can start a scalar or a [flow collection](#flow-collections) on the same line.
For instance, `--- |` introduces a literal block whose text starts on the next line.
Start a block mapping or sequence on a new line.
Only whitespace and a separated comment can follow `...`.
An indented marker in a block scalar is part of its text.
An empty stream or one containing only comments and end markers has no documents.
A start marker without content introduces a null document.

The iterator keeps the source text and scans lines as it needs them.
It can read the next start marker to find the end of the current document.
An explicit end marker lets it return without reading the following line.
Stop early to skip the rest or exhaust the iterator to check the entire stream.

## Write settings

Pass a `std/json` value or a type that implements `json/Encode` to `config/write`.
The result is `(result/T text/T config/WriteError)`.

```dx
(import config)
(import std/json)
(import std/text)

(struct Endpoint [(host text/T) (port i32/T)] :derive [json/Encode])

(test "write an endpoint with an ambiguous host name"
  (match (config/write (new Endpoint "null" 8080))
    ((Ok source) (text/= source "\"host\": \"null\"\n\"port\": 8080\n"))
    (_ false)))
```

The writer uses two spaces per level and ends the document with a line feed.
It preserves member order and number spelling.
It quotes all keys and strings so values such as `"null"` stay text.
Empty sequences and mappings use `[]` and `{}`.
Writing the parsed value normalizes spacing and discards comments and the original choice of quotes or block style.

- `(InvalidText offset)` identifies an unpaired UTF-16 surrogate in a key or value.
- `(InvalidNumber offset)` identifies a malformed JSON number token, including surrounding whitespace.
  Both offsets count UTF-16 code units from zero within the offending text.
- `(DuplicateKey key)` identifies a repeated name in one mapping.
- `KeyLimit` means the quoted spelling exceeds the [YAML limit for an implicit key](https://yaml.org/spec/1.2.2/#822-block-mappings) of 1,024 Unicode characters.
  Each supplementary character counts once and each character of an escape counts separately.
- `DepthLimit` rejects a 65th nested collection, including an empty one.
  Cyclic JSON values reach this limit.
  A shared child is written at each occurrence.

## Accepted input

This package reads a configuration subset of [YAML 1.2](https://yaml.org/spec/1.2.2/).
It accepts CR, LF and CRLF line endings and an optional initial byte order mark.
You can use the same [document markers](#read-several-documents) for a single value.

- Use spaces for indentation and keep siblings aligned.
  A sequence value can start at the same indentation as its key.
  A sequence item can start a mapping or another sequence on the same line.
- Use brackets and braces for [flow collections](#flow-collections), including nested ones.
  A trailing comma is allowed.
  Separate a plain key from its value with a colon and a space as in `{ports: [80, 443]}`.
  Quoted keys in inline mappings also allow JSON syntax such as `{"ports":[80,443]}`.
- Keys are always text and keep their original order.
  Omitted mapping values and empty documents produce null.
  Plain `~`, `null`, `true` and `false` resolve to null or a boolean.
  The words also accept title case and uppercase.
  Only numbers in JSON syntax become numbers and they keep their spelling.
  Other plain values such as `001`, `yes` and dates stay text.
- Double an apostrophe inside single quotes.
  Double quotes accept [YAML character escapes](#double-quoted-text) and literal tabs.
  A comment must start at the beginning of a line or after whitespace.
- Use `|` to keep line breaks or `>` to fold ordinary lines into paragraphs.
  Indented comments inside these blocks are content.
  The default keeps the last line break of nonempty content when present.
  Add `-` to strip trailing breaks or `+` to keep them all.
  A digit from 1 through 9 specifies indentation relative to the parent.

`config/read` rejects multiple documents.
Both readers reject directives, tags and complex keys.
An implicit key and its colon must fit on one line.
The limit of 1,024 Unicode characters before the colon includes quotes, escapes and spaces.
The reader does not expand merge keys or interpret dates and implementation-specific types.

## Anchors and aliases

Give a value an [anchor](https://yaml.org/spec/1.2.2/#692-node-anchors) such as `&ports`.
Use [an alias](https://yaml.org/spec/1.2.2/#71-alias-nodes) such as `*ports` to refer to it later in the same document.
An alias follows the most recent definition of its name, including one inside a nested collection.

```dx
(import config)

(test "share a port list between services"
  (match (config/read "web: &ports [80, 443]\nproxy: *ports\n")
    ((Ok (Object (:array {key "web" value (Array a)} {key "proxy" value (Array b)})))
      (ref/same a b))
    (_ false)))
```

The reader shares the same collection at every reference.
Mutating its array changes what you see through all its aliases.
The writer expands each occurrence and discards the anchor names.
A literal `<<` remains an ordinary key.

A key with an anchor binds its text, even when the spelling would resolve to a boolean or number in a value.
An alias can supply a key only if it refers to text.
Separate that alias from the colon with whitespace as in `*name : value` because a colon can be part of an anchor name.

An undefined or forward reference reports `Syntax`.
A recursive reference reports `Unsupported` because the configuration must be representable as a JSON tree.
The reader checks the nesting limit again at the alias.
Each document allows 1,048,576 units of alias expansion.
Each reference counts one unit per value in the referenced tree plus the UTF-16 lengths of keys, strings and number spellings.
A reference exceeding that budget reports `AliasLimit` at the `*`.
Values written directly in the document do not use this budget.

## Explicit keys in block mappings

Start an [explicit entry](https://yaml.org/spec/1.2.2/#822-block-mappings) with `?` followed by whitespace or a line break.
Use a plain, quoted or block scalar for the key.
It can span several lines or exceed the implicit key limit.
The writer always uses implicit keys and still reports `KeyLimit` for a key that is too long.

Align `:` with `?` on a following line or omit the value to get null.
A sequence or mapping can start on the same line as this colon.
An explicit key and an implicit one with the same decoded text are duplicates.
The error points at the start of the second key, including its `?` if present.

```dx
(import config)

(test "read a list under a folded key"
  (match (config/read "? >-\n  build\n  targets\n: - macos\n  - linux\n")
    ((Ok (Object (:array {key "build targets" value (Array (:array (String "macos") (String "linux")))}))) true)
    (_ false)))
```

## Flow collections

Break a line after an opening bracket, brace or colon, on either side of a comma or before a closing bracket or brace.
Indent each continuation past its enclosing block key or dash.
A flow collection at the document root can continue in the first column.
Inside braces, a key with no value maps to null.
For example, `{debug, timeout:, retries: 3}` means `{"debug": null, "timeout": null, "retries": 3}`.
A key without a colon can wrap across lines.

A [single pair](https://yaml.org/spec/1.2.2/#742-flow-mappings) in a sequence can omit its braces.
Each pair is a separate mapping and counts as one collection toward the nesting limit.
For example, `[name: api, port: 8080]` has two items and `[{name: api, port: 8080}]` has one.
In `[debug, timeout:]` the first entry is a string and the second is a mapping with a null value.
Colons inside a plain scalar such as `09:45` stay in the text.

```dx
(import config)

(test "distinguish omitted values in mappings and sequences"
  (match (config/read "[{debug, timeout:}, debug, timeout:]")
    ((Ok (Array (:array
      (Object (:array {key "debug" value (Null)} {key "timeout" value (Null)}))
      (String "debug")
      (Object (:array {key "timeout" value (Null)}))))) true)
    (_ false)))

(test "read a sequence of one-entry mappings"
  (match (config/read "[start: 09:45, start: 10:00]")
    ((Ok (Array (:array
      (Object (:array {key "start" value (String "09:45")}))
      (Object (:array {key "start" value (String "10:00")}))))) true)
    (_ false)))
```

Use a flow collection to group related settings across lines.
The brackets belong to the value of `ports`, so the closing bracket stays indented.

```dx
(import config)

(test "read a port list with comments"
  (match (config/read "ports: [\n  80, # public\n  8080,\n  ]")
    ((Ok (Object (:array {key "ports" value (Array (:array (Number "80") (Number "8080")))}))) true)
    (_ false)))
```

## Values across lines

Plain and quoted values follow [YAML line folding](https://yaml.org/spec/1.2.2/#65-line-folding).
An ordinary break becomes a space.
One or more blank lines between two lines of text give one line feed per blank line instead.
Folding removes the spaces and tabs around the break.
Indent continuations past the enclosing block key or dash, including a line with only the closing quote.
At the document root you may continue in the first column.

A comment or an unindented document marker ends a [plain value](https://yaml.org/spec/1.2.2/#733-plain-style).
The reader resolves numbers and booleans after joining the lines.

```dx
(import config)

(test "fold a description with two paragraphs"
  (match (config/read "description: 24\n  seats available\n\n  Booking required.\n")
    ((Ok (Object (:array {key "description" value (String "24 seats available\nBooking required.")}))) true)
    (_ false)))
```

An indented `#` inside quotes remains part of the value.
An unindented document marker cannot appear inside a quoted value.

In double quotes a [backslash at the end of a line](https://yaml.org/spec/1.2.2/#731-double-quoted-style) suppresses the break and keeps any spaces before it.
Blank lines still contribute line feeds.
A backslash in single quotes is literal.

```dx
(import config)

(test "fold a description and join a file name"
  (match (config/read "['hot\n  tea', \"daily-\\\n  sales.csv\"]")
    ((Ok (Array (:array (String "hot tea") (String "daily-sales.csv")))) true)
    (_ false)))
```

## Double-quoted text

Only double quotes decode [YAML character escapes](https://yaml.org/spec/1.2.2/#57-escaped-characters).
Short escapes include `\0`, `\a`, `\v`, `\e`, `\N`, `\_`, `\L` and `\P`.
Use `\x`, `\u` or `\U` with exactly two, four or eight hexadecimal digits.
A pair of adjacent `\u` escapes can also encode one supplementary character as in JSON.
An isolated surrogate or a value above `U+10FFFF` is a syntax error.

```dx
(import config)

(test "decode quoted keys and values"
  (match (config/read "\"\\x69con\": \"\\U0001F34B\"")
    ((Ok (Object (:array {key "icon" value (String "🍋")}))) true)
    (_ false)))
```

## Locate a problem

The error includes a one-based line and UTF-16 column, excluding the initial byte order mark.
A repeated key points at its second occurrence even if the two spellings differ.
The limit of 64 nested collections counts block and inline collections together.

```dx
(import config)

(test "locate a duplicate port"
  (match (config/read "port: 80\n'port': 443")
    ((Err {line 2 column 1 kind (DuplicateKey "port")}) true)
    (_ false)))
```

## Try it

Run these checks from the collection root with [the collection toolchain](../../../README.md#find-a-package).

```sh
dx test --workspace . incubator/format/yaml
dx test --workspace . --markdown incubator/format/yaml
```

Use the [Git dependency example](../../../README.md#try-a-package) with directory `incubator/format/yaml`.
For a dependency named `settings`, import `settings/config`.
