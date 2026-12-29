# Model Context Protocol initialization, metadata, resources and tools

Use `handshake` to [initialize a connection](#initialization) with a 2025-11-25 peer.
Use `revision` to prepare requests and check responses for the [2026-07-28 MCP revision](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning).
Use `resource` to exchange a resource URI and [one text item](#reading-one-text-resource).
Use `tool` to [list and call tools](#listing-and-calling-tools) and [exchange tool results](#exchanging-tool-results).
The modules take and return dX values.
The caller owns the transport, JSON-RPC envelopes, permissions, timeouts and retry policy.

## Initialization

For the [2025-11-25 lifecycle](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle), send `Initialize` as the parameters of `initialize`.
Read `InitializeResult` from the successful response.
These records cover the required fields, including the implementation name and version.
Use a capability record for the fields you need or `handshake/Capabilities` for an object with arbitrary distinct keys.
Each generic argument must encode an object.

```dx
(import handshake)
(import revision)
(import std/json)
(import std/map)
(import std/text)

(struct/private Empty [] :derive [json/Encode])
(struct/private Features [(tools Empty)] :derive [json/Encode])

(test "the client can find the tools capability in a server reply"
  (let/* [
    (request (new (handshake/Initialize Empty)
      (revision/legacy) (new Empty) (new handshake/Info "editor" "1")))
    (reply (new (handshake/InitializeResult Features)
      (revision/legacy) (new Features (new Empty)) (new handshake/Info "catalog" "2")))]
    (and
      (match ((json/decode (handshake/Initialize handshake/Capabilities)) (json/of request))
        ((Ok {clientInfo {name "editor"} capabilities caps}) (= (map/size caps) 0))
        (_ false))
      (match ((json/decode (handshake/InitializeResult handshake/Capabilities)) (json/of reply))
        ((Ok {protocolVersion version capabilities caps})
          (and (text/= version (revision/legacy))
            (match (map/get caps "tools") ((Some (Object _)) true) (_ false))))
        (_ false)))))
```

Check that the server selected a supported revision before sending `notifications/initialized`.
The caller controls that transition and decides which capabilities to use.
For the per-request revision, use [discovery](#discovery).

## Discovery

A client constructs metadata once and attaches it to each request.
A server validates each request independently.
The following test passes a [discovery](https://modelcontextprotocol.io/specification/2026-07-28/server/discover) payload between a client and a server.

```dx
(import revision)
(import std/json)
(import std/option)
(import std/result)

(struct/private Empty [] :derive [json/Encode])
(struct/private Capabilities [(tools Empty)] :derive [json/Encode])

(fn/private discover [(params json/T)] (result/T json/T text/T)
  (let/* [
    (_ (try/result (revision/validate params) :map-error (lambda [e] (get e message))))
    (body (try/result (revision/discovery (json/of (new Capabilities (new Empty))))
      :map-error (lambda [e] (get e message))))]
    (result/map-error (revision/decorate body "catalog" "1" true) (lambda [e] (get e message)))))

(test "the client can read the discovery reply"
  (let empty (json/of (new Empty))
    (match (revision/metadata "reader" "2" empty)
      ((Ok meta)
        (match (revision/attach meta empty)
          ((Ok params)
            (match (discover params)
              ((Ok reply)
                (and (revision/complete reply true)
                  (match (revision/capabilities reply)
                    ((Some caps) (option/is-some (json/field caps "tools")))
                    (_ false))))
              (_ false)))
          (_ false)))
      (_ false))))
```

## Reading one text resource

Use `resource/Read` for the parameters of [resources/read](https://modelcontextprotocol.io/specification/2026-07-28/server/resources).
Check permissions, reject duplicate JSON keys and validate protocol metadata before selecting fields.
This example exchanges the payloads without a transport.

```dx
(import resource)
(import std/json)
(import std/text)

(test "check the returned URI before displaying a note"
  (let params (json/of (new resource/Read "mem:chapter%201"))
    (match ((json/decode resource/Read) params)
      ((Ok {uri requested})
        (let reply (resource/text-result requested "text/plain" "Introduction")
          (match (resource/single-text reply)
            ((Ok {uri returned text body})
              (and (text/= returned requested) (text/= body "Introduction")))
            (_ false))))
      (_ false))))
```

`text-result` builds one text item with its MIME type.
For a modern response, decorate that payload and check the result type before reading it.
For either protocol version, pass the result object to `single-text`.
It preserves the URI and text exactly and ignores other metadata, including the MIME type.
The caller decides which URI is acceptable.

MCP can return multiple items or binary content.
This helper deliberately reads just one text item.
It reports `ExpectedOne` when `contents` is missing, malformed, empty or has several entries.
Any `blob` field on a single item gives `Binary`, even alongside text.
A missing or non-string URI or text gives `InvalidText`.

## Listing and calling tools

Use `tool/List` and `tool/Page` for the parameters and result of [`tools/list`](https://modelcontextprotocol.io/specification/2026-07-28/server/tools).
Use `tool/Call` for the parameters of `tools/call`.
A page keeps each descriptor as a JSON value so you can select the tools you allow before decoding their schemas.
The caller checks the revision metadata and result type, limits the number of pages and handles repeated cursors.

```dx
(import tool)
(import std/array)
(import std/json)
(import std/option)
(import std/text)

(struct/private Schema [(type text/T)] :derive [json/Encode])
(struct/private Description [(name text/T) (inputSchema Schema)] :derive [json/Encode])
(struct/private Arguments [(city text/T)] :derive [json/Encode json/Decode])

(test "carry a cursor into the next request"
  (let/* [
    (item (json/of (new Description "weather" (new Schema "object"))))
    (page (new tool/Page (array/literal _ item) (variant _ Some "opaque")))]
    (match ((json/decode tool/Page) (json/of page))
      ((Ok {tools (:array entry) nextCursor next})
        (and
          (match (json/field entry "name") ((Some (String "weather")) true) (_ false))
          (match (json/field (json/of (new tool/List next)) "cursor")
            ((Some (String "opaque")) true)
            (_ false))))
      (_ false))))

(test "decode the arguments for a known tool"
  (let call (new tool/Call "weather" (variant _ Some (json/of (new Arguments "Oslo"))))
    (match ((json/decode tool/Call) (json/of call))
      ((Ok {name "weather" arguments (Some args)})
        (match ((json/decode Arguments) args)
          ((Ok {city "Oslo"}) true)
          (_ false)))
      (_ false))))
```

`None` omits a cursor or the arguments field.
Use `None` for the first request and for the last page.
For a call, distinguish absent arguments from an explicit empty object.
The record preserves any supplied JSON value, including an explicit `null`.
Check that the value is an object, validate it against the tool schema and check permission before running any code.

## Exchanging tool results

A server can offer both a structured value and its JSON text to a client.
`tool/structured-result` encodes the fallback before constructing the result.
An invalid JSON number or cycle returns the original `json/WriteError`.
The structured field keeps the supplied value, so changing an array or object after the call can make it disagree with the text.
Finish editing the value before calling the builder and leave it unchanged until you send the reply.

```dx
(import tool)
(import std/json)
(import std/text)

(struct/private Score [(points i32/T)] :derive [json/Encode])

(test "the fallback carries the same score"
  (let value (json/of (new Score 27))
    (match (tool/structured-result value)
      ((Ok reply)
        (match (tool/text-content reply)
          ((Ok (:array body))
            (match (json/write value)
              ((Ok expected) (text/= expected body))
              (_ false)))
          (_ false)))
      (_ false))))

(test "a tool can report failure with one text block"
  (let reply (tool/text-result "No score" true)
    (match (json/field reply "isError")
      ((Some (Bool true))
        (match (tool/text-content reply)
          ((Ok (:array "No score")) true)
          (_ false)))
      (_ false))))
```

Both builders set `isError` to false by default.
For [2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/server/tools#structured-content), pass an object as the structured value.
For [2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/server/tools#structured-content), other JSON values are also possible.
Check the negotiated revision and output schema before sending.

On receipt, check the result type, error flag and any structured value separately.
`text-content` reads only the `content` array.
It returns the strings in order, preserving empty blocks and line endings.
A missing or non-array field returns `MissingContent`.
A block without type `text` returns `NotText`.
A text block without a string body returns `InvalidText`.
Any failure discards the whole selection.

## Choosing the operation

- `legacy` returns the handshake identifier `2025-11-25`.
  `modern` returns the per-request identifier `2026-07-28`.
  Clients manage the handshake and choose which version to use.
- `indicated` recognizes discovery or the presence of per-request protocol fields.
  Always call `validate` before handling a modern operation.
  It checks the version and the shape of the capability object.
  A missing or non-string [protocol version](https://modelcontextprotocol.io/specification/2026-07-28/basic/index#per-request-protocol-fields) returns invalid parameters (`-32602`).
  An unsupported version string returns `-32022` with both `requested` and `supported`.
  The calling application decides which capabilities it requires and which actions are allowed.
- `metadata` takes the client name, version and capabilities.
  `attach` adds the resulting member to a parameter object.
  Existing extension metadata is preserved.
  Both `attach` and `decorate` reject a non-object `_meta`, duplicate keys or a collision with the fields they add.
- `discovery` returns a payload advertising the per-request identifier and the supplied capabilities.
  `decorate` adds completion and server information.
  Pass `true` for cacheable methods such as discovery to add a private zero TTL.
  The caller decides which methods are cacheable.
- `complete` checks the [result type](https://modelcontextprotocol.io/specification/2026-07-28/basic/index) and, when requested, cache fields.
  For a [cacheable result](https://modelcontextprotocol.io/specification/2026-07-28/server/utilities/caching), it requires a `public` or `private` scope and a finite nonnegative lifetime in whole milliseconds.
  An omitted result type is accepted for compatibility.
  Use `:explicit true` to require an explicit `complete`.
  `capabilities` reads the discovery payload after this check.

The `revision` module checks for duplicate names in the objects it inspects.
It leaves nested application data untouched.
Bound the input and validate application-specific fields at the transport boundary.

## Try it

With dX v0.17.0, run the tests and examples from the repository root.

```sh
dx test incubator/protocol/mcp
dx test incubator/protocol/mcp/README.md
```

Use the [Git pin example](../../../README.md#try-a-package) with the directory `incubator/protocol/mcp`.
If the dependency is named `protocol`, import `protocol/revision`, `protocol/resource` or `protocol/tool`.
