# Model Context Protocol metadata

Use `revision` to prepare requests and check responses for the [2026-07-28 MCP revision](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning).
The module takes and returns dX values.
The caller owns the transport, JSON-RPC envelopes, permissions, timeouts and retry policy.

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

The module checks for duplicate names in the objects it inspects.
It leaves nested application data untouched.
Bound the input and validate application-specific fields at the transport boundary.

## Try it

With dX v0.17.0, run the tests and the example from the repository root.

```sh
dx test incubator/protocol/mcp
dx test incubator/protocol/mcp/README.md
```

Use the [Git pin example](../../../README.md#try-a-package) with the directory `incubator/protocol/mcp`.
If the dependency is named `protocol`, import `protocol/revision`.
