# Agent Client Protocol prompt turns

Use `turn` for the [ACP v1 prompt turn](https://agentclientprotocol.com/protocol/v1/prompt-turn).
It represents prompts, updates, cancellation and completion as dX values.
The client and the agent can use the same records.
The caller manages initialization, sessions, capabilities, transport, permission checks and the lifetime of pending requests.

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
