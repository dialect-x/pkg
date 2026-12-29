# Agent Client Protocol sessions, prompt turns and permissions

Use `turn` for the [ACP v1 prompt turn](https://agentclientprotocol.com/protocol/v1/prompt-turn).
It represents prompts, updates, cancellation and completion as dX values.
The client and the agent can use the same records.
The caller manages initialization, sessions, capabilities, transport, permission checks and the lifetime of pending requests.

## Open or reconnect to a session

Use `session` for the core [session setup requests](https://agentclientprotocol.com/protocol/v1/session-setup).
The client chooses a request only after checking the agent's capabilities.
Call `open` to start a new session.
For an existing session, call `load` to receive its history or `resume` to reconnect without replay.
Call `close` to end the active session.

```dx
(import session)
(import std/array)
(import std/json)
(import std/jsonrpc :as rpc)
(import std/text)

(test "receive a load request with an explicit server list"
  (let request (session/load (variant _ String "client-7")
    (new session/Load "example" "/work" (array/literal json/T)))
    (and (text/= (get request method) "session/load")
      (match (get request params)
        ((Some (Named fields))
          (match ((json/decode session/Load) (variant _ Object fields))
            ((Ok {sessionId "example" cwd "/work" mcpServers (:array)}) true)
            (_ false)))
        (_ false)))))
```

Decode `session/new`, `session/load` and `session/resume` with `session/Open`, `session/Load` and `session/Resume` respectively.
Decode `session/close` with `turn/Session`.
Only `Resume` accepts a missing `mcpServers` array and reads it as empty.
A present value must be an array for all three setup requests.

The records keep server entries in order as JSON values.
Check that `cwd` is an allowed absolute path and validate the server definitions before using them.
Keep the original parameters if you need other fields such as `additionalDirectories` or `configOptions`.

## Send and receive a prompt

The request builder keeps the client's JSON-RPC identifier.
Pass additional content blocks with `:blocks` to append them after the leading text block.
Use `request` with an explicit `Prompt` to supply the entire sequence.

```dx
(import turn)
(import std/json)
(import std/jsonrpc :as rpc)
(import std/text)

(test "the agent receives one text block"
  (let message (turn/prompt (variant _ String "turn-1") "example" "Hello")
    (match (get message params)
      ((Some (Named fields))
        (match ((json/decode turn/Prompt) (variant _ Object fields))
          ((Ok {sessionId "example" prompt (:array block)})
            (match ((json/decode turn/Text) block)
              ((Ok {type "text" text "Hello"}) true)
              (_ false)))
          (_ false)))
      (_ false))))

(test "the agent sends a notification and completes the turn"
  (let reply (json/of (new turn/Done (variant _ Complete)))
    (and (rpc/is-notification (turn/message "example" "Hi"))
      (match ((json/decode turn/Done) reply)
        ((Ok {stopReason reason}) (text/= (turn/reason reason) "end_turn"))
        (_ false)))))
```

## Handle a turn

Use `message` for an agent text chunk and `user` for a user text chunk.
Use `update` with an encodable record for other session updates.
Inspect the discriminator of a received block or update before consuming its fields.
The generic envelopes preserve the supplied JSON values, including extension data.
The typed records decode only the fields they declare.

Serialize requests and notifications with `std/jsonrpc`.
A client can send `cancel` for the session while a prompt is pending.
The notification has no request ID.
The agent completes the original prompt with a `Done` value.
Unknown stop reasons fail decoding.

## Publish a plan

Use `plan` for [ACP v1 plan updates](https://agentclientprotocol.com/protocol/v1/agent-plan).
Decode the `update` field of a `session/update` notification as a `plan/Change`.
A `Checklist` replaces the session checklist.
Send only this form unless the client advertised the `plan` capability at initialization.

```dx
(import plan)
(import std/array)
(import std/json)
(import std/jsonrpc)

(test "an empty checklist clears the previous steps"
  (let change (variant plan/Change Checklist (array/literal _))
    (and
      (jsonrpc/is-notification (plan/notify "s" change))
      (match ((json/decode plan/Change) (json/of change))
        ((Ok (Checklist (:array))) true)
        (_ false)))))
```

With the capability, use `Items` for a checklist with an ID or `Markdown` for a document.
Each replaces the entire plan with that ID in that session, even when its type changes.
Pass the complete Markdown text and optionally an absolute file path.
The codec treats the path as data. It never opens a file.
`Remove` drops one ID. Ignore a removal for an unknown ID.

The caller supplies entry priorities (`high`, `medium`, `low`) and statuses
(`pending`, `in_progress`, `completed`). The codec preserves these strings.

## Advertise commands

Use `available` for the [ACP v1 command menu](https://agentclientprotocol.com/protocol/v1/slash-commands).
The agent sends a complete list, including an empty list to clear the menu.
Route each `session/update` by session and `sessionUpdate` first.
Pass the entire inner `update` object, including its tag, to `available/Update`.
An omitted or null `input` means the command has no hint.
Encoding a command with no hint writes an explicit null.
Clients decide which names to show and how to handle user input.

```dx
(import available)
(import std/array)
(import std/json)
(import turn)

(test "receive one command with an input hint"
  (let request (available/notify "desk" (array/literal _
    (new available/Command "find" "Find records" (variant _ Some (new available/Hint "pattern")))))
    (match (get request params)
      ((Some (Named fields))
        (match ((json/decode turn/Update) (variant _ Object fields))
          ((Ok {sessionId "desk" update data})
            (match ((json/decode available/Update) data)
              ((Ok {sessionUpdate "available_commands_update"
                availableCommands (:array {name "find" input (Some {hint "pattern"})})}) true)
              (_ false)))
          (_ false)))
      (_ false))))
```

## Read a session configuration

Use `config` for the select and boolean controls in [ACP session configuration](https://agentclientprotocol.com/protocol/v1/session-config-options).
The agent sends an ordered list of controls.
When a request returns a new list, the client replaces the entire previous list.
A select control can contain a flat list or groups of choices.
Use `offered` to check a proposed identifier against the latest menu.

```dx
(import config)
(import std/array)
(import std/json)
(import std/result)

(test "choose a value from the new menu"
  (let/* [
    (item (new config/Choice "fast" "Fast" (variant _ None)))
    (menu (variant config/Menu Flat (array/literal _ item)))
    (field (new config/Field "speed" "Speed" (variant _ Some "speed")
      (variant _ None) (variant _ Select "fast" menu)))
    (response (json/of (new config/Snapshot (array/literal _ field))))]
    (match ((json/decode config/Snapshot) response)
      ((Ok {configOptions (:array {id "speed" control (Select _ choices)})})
        (and (config/offered choices "fast") (! (config/offered choices "slow"))))
      (_ false))))
```

A `Toggle` carries a boolean and has no choice list.
The caller must negotiate support before sending one.
A `Select` carries a text identifier even if that identifier is `"true"`.
An empty list of choices decodes as `Flat`.
Missing and null descriptions and categories both decode as `None`.

`Snapshot` expects every entry to be a supported control.
A client that also accepts future control types can dispatch by `type` and decode individual known entries as `Field`.
Treat a malformed known control as a decoding error.
The caller checks the size, identifiers, display text and duplicate entries before using a menu.

## Report context and cost

Use `usage` for the [ACP v1 usage update](https://agentclientprotocol.com/protocol/v1/schema).
The agent sends a complete snapshot for a session.
The client routes by session ID and passes the inner `update` object to `usage/Snapshot`.
Replace the previous values on each update.
The token count describes the current context and the cost is cumulative.

```dx
(import usage)
(import std/json)
(import std/jsonrpc)
(import std/text)

(test "a session reports a token window and cumulative cost"
  (let/* [
    (window (new usage/Snapshot
      (new usage/Count (i64/from-i32 42))
      (new usage/Count (i64/from-i32 4096))
      (variant _ Some (new usage/Cost (new usage/Amount "0.125") "credits"))))
    (notice (usage/notify "desk" window))]
    (match (get notice params)
      ((Some (Named fields))
        (match (json/field (variant _ Object fields) "update")
          ((Some update)
            (match ((json/decode usage/Snapshot) update)
              ((Ok {used {bits n} cost (Some {amount {token value} currency "credits"})})
                (and (i64/= n (i64/from-i32 42)) (text/= value "0.125")))
              (_ false)))
          (_ false)))
      (_ false))))
```

`Count` keeps all 64 bits of each unsigned integer.
Use unsigned comparisons when the high bit can be set.
An absent or null cost decodes as `None`.
`Amount` preserves the JSON number token so the receiver chooses the precision.
When building an amount, supply a valid JSON number such as `"0.125"`.
`jsonrpc/write-request` checks the token and emits a number on the wire.
Choose display limits for counts, amounts and units in the client.

## Reply to a permission request

Decode the params of [`session/request_permission`](https://agentclientprotocol.com/protocol/v1/tool-calls#requesting-permission) as `permission/Request` to identify the session, tool call and offered options.
Keep the original params to inspect the full tool update.
Encoding the record again writes only its declared fields and drops details such as the tool title and input.

The client checks the active turn and decides whether an offered option is appropriate.
Check that the chosen ID identifies exactly one option before using `permission/selected`.
The encoder does not check the ID or make a decision.
Use `permission/cancelled` when the turn is cancelled.
Pass the incoming JSON-RPC request ID to both functions.
The tool call ID identifies the operation within the session.

```dx
(import permission)

(test "cancelling a request keeps its ID and selects no option"
  (match (permission/cancelled (variant _ String "req-4"))
    ({id (String "req-4") outcome (Ok (Object (:array
      {key "outcome" value (Object (:array {key "outcome" value (String "cancelled")}))})))}
      true)
    (_ false)))
```

## List sessions

Use [listing](listing.dx) for the shared fields of [session/list](https://agentclientprotocol.com/protocol/v1/session-list).
Wait for the peer to advertise the list capability.
For an unfiltered first page use `(new listing/Filter {})`.
Keep the filters and pass the next cursor unchanged until the agent returns no cursor.

```dx
(import listing)
(import std/array)
(import std/json)
(import std/text)

(test "an agent page determines the next client request"
  (let/* [
    (directory "/work")
    (item (new listing/Info {sessionId "s1" cwd directory title "Build"}))
    (response (new listing/Page {sessions (array/literal _ item) nextCursor "part/2"}))]
    (match ((json/decode listing/Page) (json/of response))
      ((Ok {sessions (:array {sessionId "s1"}) nextCursor cursor})
        (let req (listing/request (variant _ String "q2")
          (new listing/Filter (variant _ Some directory) cursor))
          (and (text/= (get req method) "session/list")
            (match (get req params)
              ((Some (Named fields))
                (match ((json/decode listing/Filter) (variant _ Object fields))
                  ((Ok {cwd (Some "/work") cursor (Some "part/2")}) true)
                  (_ false)))
              (_ false)))))
      (_ false))))
```

The codec treats missing and null optional fields as absent and omits them on output.
It rejects a wrong type in a known field or a malformed session, even in a longer page.
Use it when both sides need the session ID, working directory, title and update time.
It ignores extension data, including `_meta` and `additionalDirectories`.
Do not use the projection to forward a complete response or to manage additional roots.

The caller checks duplicate keys on input and enforces size limits.
It must check that each `cwd` is absolute for the agent's filesystem and that a requested directory is allowed before acting on it.
The codec treats paths, timestamps and cursors as text.
It never opens a directory or a saved session.

## Change a title

Use [metadata](metadata.dx) for [ACP v1 session titles](https://agentclientprotocol.com/protocol/v1/session-titles).
Check `sessionCapabilities.title` before sending `metadata/rename`.
The agent decodes the request as `metadata/Rename`, checks authorization and chooses which title to store.
Display the `metadata/Title` returned by the agent.
It can differ from the request.

An agent can send a `session_info_update` independently of a rename.
Route by session ID and update type before decoding `metadata/Patch`.
A patch distinguishes an omitted field, a JSON null and a string.
Omitting a field keeps its previous value.
A JSON null clears it.
A string replaces it.
For example, the following notification clears the title without changing the last activity time.

```dx
(import metadata)
(import std/json)
(import turn)

(test "the agent clears only the title"
  (let req (metadata/notify "s1" (new metadata/Patch {title (variant _ None)}))
    (match (get req params)
      ((Some (Named fields))
        (match ((json/decode turn/Update) (variant _ Object fields))
          ((Ok {sessionId "s1" update data})
            (match (json/field data "sessionUpdate")
              ((Some (String "session_info_update"))
                (match ((json/decode metadata/Patch) data)
                  ((Ok {title (Some (None)) updatedAt (None)}) true)
                  (_ false)))
              (_ false)))
          (_ false)))
      (_ false))))
```

With a named constructor, leave out a field to preserve it or write `title (variant _ Some "Build")` to replace it.
A rename request and its response both require a string.
Check the title and timestamp before display.
The codec checks field types and ignores extra fields.
The caller manages storage, capability negotiation and update order.
