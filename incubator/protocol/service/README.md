# Typed service catalogs and transport adapters

Use `catalog` to [declare methods](#declare-a-method) that CLI, JSON-RPC, MCP, HTTP and WebSocket adapters can share.
Use `call` to validate named JSON arguments and invoke a handler.
Use `rpc` to [dispatch JSON-RPC 2.0](#dispatch-json-rpc) through the same catalog.
Use `cli` to parse named flags, `http` to map one request, `mcp` to dispatch MCP tool methods and `ws` to handle one WebSocket text message.
The modules take and return dX values.
The caller owns the transport, permissions, timeouts and retry policy.

## Declare a method

A method has a name, a summary and named parameters.
Each parameter is text, an integer, a boolean or an unchecked JSON value.
`catalog/create` rejects empty or duplicate names.

```dx
(import catalog)
(import std/array)
(import std/option)
(import std/result)

(test "a greeting method keeps its required name"
  (match (catalog/create (array/literal _
    (new catalog/Method "greet" "Greet someone."
      (array/literal _ (new catalog/Param "name" (variant _ Text) true "Who to greet.")))))
    ((Ok built)
      (match (catalog/find built "greet")
        ((Some method) (= (array/length (get method params)) 1))
        (_ false)))
    (_ false)))
```

## Dispatch JSON-RPC

Named parameters become a JSON object.
A missing or null parameter list is an empty object.
Positional parameters are rejected.
Unknown methods return `-32601`.
Invalid arguments return `-32602`.

```dx
(import call)
(import catalog)
(import rpc)
(import std/array)
(import std/json)
(import std/option)
(import std/result)
(import std/text)

(fn built [] catalog/Catalog
  (match (catalog/create (array/literal _
    (new catalog/Method "greet" "Greet someone."
      (array/literal _ (new catalog/Param "name" (variant _ Text) true "Who to greet.")))))
    ((Ok catalog) catalog)
    (_ (new catalog/Catalog (array/literal _)))))

(fn greet [(_ text/T) (params json/T)] (result/T json/T call/Error)
  (match (json/field params "name")
    ((Some (String who)) (variant _ Ok (variant json/T String (text/format "Hello, " who "!"))))
    (_ (raise (variant _ Failed "name")))))

(test "JSON-RPC greet returns a greeting"
  (match (rpc/handle (built) greet
    "{\"jsonrpc\":\"2.0\",\"method\":\"greet\",\"params\":{\"name\":\"Ada\"},\"id\":1}")
    ((Ok (Some reply))
      (text/= reply "{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":\"Hello, Ada!\"}"))
    (_ false)))
```

## Parse a command line

`cli/parse` treats an empty argument list or `--help` as catalog help.
`METHOD --help` describes one method.
Named options become the same JSON object that JSON-RPC uses.
A boolean flag without a value is true.

```dx
(import catalog)
(import cli)
(import std/array)
(import std/result)
(import std/text)

(fn built [] catalog/Catalog
  (match (catalog/create (array/literal _
    (new catalog/Method "greet" "Greet someone."
      (array/literal _ (new catalog/Param "name" (variant _ Text) true "Who to greet.")))))
    ((Ok catalog) catalog)
    (_ (new catalog/Catalog (array/literal _)))))

(test "CLI help names the greet method"
  (match (cli/parse (built) (array/literal _))
    ((Ok (Help body)) (text/contains body "greet  Greet someone."))
    (_ false)))
```

## Map one HTTP request

`GET /` lists methods.
`GET /METHOD` reads named query fields.
`POST /METHOD` reads a JSON object body.
The adapter returns a status, content type and body without opening a socket.

```dx
(import call)
(import catalog)
(import http)
(import std/array)
(import std/json)
(import std/option)
(import std/result)
(import std/text)

(fn built [] catalog/Catalog
  (match (catalog/create (array/literal _
    (new catalog/Method "greet" "Greet someone."
      (array/literal _ (new catalog/Param "name" (variant _ Text) true "Who to greet.")))))
    ((Ok catalog) catalog)
    (_ (new catalog/Catalog (array/literal _)))))

(fn greet [(_ text/T) (params json/T)] (result/T json/T call/Error)
  (match (json/field params "name")
    ((Some (String who)) (variant _ Ok (variant json/T String (text/format "Hello, " who "!"))))
    (_ (raise (variant _ Failed "name")))))

(test "POST /greet returns the greeting"
  (match (http/route (built) greet "POST" "/greet" (variant _ None) "{\"name\":\"Ada\"}")
    ((Ok reply) (and (= (get reply status) 200) (text/= (get reply body) "\"Hello, Ada!\"")))
    (_ false)))
```

## Dispatch MCP and WebSocket messages

`mcp/handle` answers `initialize`, `tools/list` and `tools/call`.
Each catalog method becomes one tool.
`ws/handle` treats one text message as JSON-RPC.

```dx
(import call)
(import catalog)
(import mcp)
(import std/array)
(import std/json)
(import std/option)
(import std/result)
(import std/text)
(import ws)

(fn built [] catalog/Catalog
  (match (catalog/create (array/literal _
    (new catalog/Method "greet" "Greet someone."
      (array/literal _ (new catalog/Param "name" (variant _ Text) true "Who to greet.")))))
    ((Ok catalog) catalog)
    (_ (new catalog/Catalog (array/literal _)))))

(fn greet [(_ text/T) (params json/T)] (result/T json/T call/Error)
  (match (json/field params "name")
    ((Some (String who)) (variant _ Ok (variant json/T String who)))
    (_ (raise (variant _ Failed "name")))))

(test "MCP lists greet as a tool"
  (match (mcp/handle (built) greet "greeter" "1"
    "{\"jsonrpc\":\"2.0\",\"method\":\"tools/list\",\"params\":{},\"id\":1}")
    ((Ok (Some reply)) (text/contains reply "\"name\":\"greet\""))
    (_ false)))

(test "a WebSocket message greets Ada"
  (match (ws/handle (built) greet
    "{\"jsonrpc\":\"2.0\",\"method\":\"greet\",\"params\":{\"name\":\"Ada\"},\"id\":1}")
    ((Ok (Some reply))
      (text/= reply "{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":\"Ada\"}"))
    (_ false)))
```

## Try it

With [the collection toolchain](../../../README.md#find-a-package), run the tests and examples from the repository root.

```sh
dx test incubator/protocol/service
dx test incubator/protocol/service/README.md
```

Use the [Git pin example](../../../README.md#try-a-package) with the directory `incubator/protocol/service`.
If the dependency is named `protocol`, import `protocol/catalog`, `protocol/call`, `protocol/rpc`, `protocol/cli`, `protocol/http`, `protocol/mcp` or `protocol/ws`.
