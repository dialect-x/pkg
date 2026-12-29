# Report ACP session usage as CSV

Read one JSON-RPC message per line from an Agent Client Protocol session.
Use the default mode for a history of context changes or `--latest` for one row per session.
A session can shrink after compaction.
Its cost is cumulative, so adding its updates would count earlier usage again.

## Run the report

From the package collection root with [dX v0.21.0](https://github.com/dialect-x/dx/releases/tag/v0.21.0) or later, try this sample.

```sh
dx run --workspace . incubator/tooling/usage-report/main.dx --latest <<'JSON'
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"dev,2","update":{"sessionUpdate":"usage_update","used":700,"size":8192,"cost":{"amount":1.2300,"currency":"credits"}}}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"dev,2","update":{"sessionUpdate":"usage_update","used":501,"size":8192}}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"a","update":{"sessionUpdate":"usage_update","used":9007199254740993,"size":18446744073709551615,"cost":{"amount":0.00100e+12,"currency":"CHF"}}}}
JSON
```

```csv
session,used,size,amount,currency
a,9007199254740993,18446744073709551615,0.00100e+12,CHF
"dev,2",501,8192,,
```

The [ACP decoder](../../protocol/acp/README.md#report-context-and-cost) keeps the full unsigned counts and original decimal amount.
A missing or null cost clears both cost fields.
A reported zero remains zero.
When importing the CSV, choose text columns for values that your spreadsheet might round.

Without `--latest`, the command sends the header immediately and writes each usage row as it arrives.
With `--latest`, it keeps the last complete update per session ID, sorts by ID and writes the header and rows after a successful end of input.
An input failure leaves earlier streaming output intact and suppresses all output in latest mode.

The [line reader](../../io/line-reader) defaults here to 1,048,576 bytes per line.
Set `--max-bytes N` to change that bound.
It excludes the LF and counts a preceding CR.
The last line may omit LF.
The report ignores valid JSON-RPC responses, other methods and other named session updates.
An invalid envelope, invalid usage snapshot, malformed UTF-8 or long line stops processing with a one-based line number on standard error.
The parser checks the fields it reads and does not validate unrelated protocol payloads.

## Embed a report

[Pin the package](../../../README.md#try-a-package) at `incubator/tooling/usage-report` and import `report` through your dependency prefix.
Feed bytes in any chunk sizes and call `finish` once at EOF.
The callback receives one complete CSV record without a trailing line break.
Use `read` and `fields` separately to supply another output format.

```dx
(import report)
(import std/array)
(import std/result)
(import std/utf8)
(import std/vector)

(test "a numeric zero is a measurement"
  (let/* [
    (out ((vector/create text/T)))
    (source "{\"jsonrpc\":\"2.0\",\"method\":\"session/update\",\"params\":{\"sessionId\":\"s\",\"update\":{\"sessionUpdate\":\"usage_update\",\"used\":1,\"size\":10,\"cost\":{\"amount\":0,\"currency\":\"credits\"}}}}")]
    (match (report/create (lambda [row] (vector/push out row)))
      ((Ok stream)
        (match (utf8/encode source)
          ((Ok chunk) (and (result/is-ok (report/feed stream chunk))
            (result/is-ok (report/finish stream))
            (match (array/of-vector out) ((:array _ "s,1,10,0,credits") true) (_ false))))
          (_ false)))
      (_ false))))
```
