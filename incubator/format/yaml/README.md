# YAML configuration

Read one configuration document with `config/read`.
It returns a `std/json` value so you can use the same typed decoder for YAML and JSON settings.
The reader works entirely in memory and requires no host access.

## Decode settings

```dx
(import config)
(import std/json)
(import std/text)

(struct/private Settings [(host text/T) (port i32/T) (enabled bool/T)] :derive [json/Decode])

(test "read server settings"
  (match (config/read "host: localhost\nport: 8080\nenabled: true\n")
    ((Ok value)
      (match ((json/decode Settings) value)
        ((Ok {host "localhost" port 8080 enabled true}) true)
        (_ false)))
    (_ false)))
```

## Accepted input

This package reads a configuration subset of [YAML 1.2](https://yaml.org/spec/1.2.2/).
It accepts CR, LF and CRLF line endings and an optional initial byte order mark.
You can delimit one document with `---` and `...` on their own lines.

- Use spaces for indentation and keep siblings aligned.
  A sequence value can start at the same indentation as its key.
  A sequence item can start a mapping or another sequence on the same line.
- Use brackets and braces for single-line collections, including nested ones.
  A trailing comma is allowed.
  Inline mappings need an explicit value for each key.
  Separate a plain key from its value with a colon and a space as in `{ports: [80, 443]}`.
  Quoted keys in inline mappings also allow JSON syntax such as `{"ports":[80,443]}`.
- Keys are always text and keep their original order.
  Empty block values and empty documents produce null.
  Plain `~`, `null`, `true` and `false` resolve to null or a boolean.
  The words also accept title case and uppercase.
  Only numbers in JSON syntax become numbers and they keep their spelling.
  Other plain values such as `001`, `yes` and dates stay text.
- Double an apostrophe inside single quotes.
  Double quotes accept JSON string escapes.
  A comment must start at the beginning of a line or after whitespace.
- Use `|` to keep line breaks or `>` to fold ordinary lines into paragraphs.
  Indented comments inside these blocks are content.
  The default keeps the last line break of nonempty content when present.
  Add `-` to strip trailing breaks or `+` to keep them all.
  A digit from 1 through 9 specifies indentation relative to the parent.

The reader rejects multiple documents, directives, tags, anchors, aliases and complex keys.
Plain and quoted scalars must fit on one line.
The reader does not expand merge keys or interpret dates and implementation-specific types.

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

Run these checks from the collection root with dX v0.19.0.

```sh
dx test --workspace . incubator/format/yaml
dx test --workspace . --markdown incubator/format/yaml
```

Use the [Git dependency example](../../../README.md#try-a-package) with directory `incubator/format/yaml`.
For a dependency named `settings`, import `settings/config`.
