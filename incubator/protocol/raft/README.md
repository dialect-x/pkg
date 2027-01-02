# Raft

Use `node` to keep identical application state on several machines while a minority of them fails.
A node is a persistent value that turns events into work for the host.
It performs no I/O and reads no clock, so any transport, encoding and storage can carry it.

| Module | Contents |
| --- | --- |
| [node](node.dx) | Elections, replication, snapshots, reads, leadership transfer and membership changes. |
| [message](message.dx) | The messages that a transport encodes and delivers. |
| [log](log.dx) | Entries, snapshots and the persistent log. |
| [membership](membership.dx) | Voters, learners and majorities. |
| [storage](storage.dx) | The durable state and a reference for applying each write. |

Both type parameters belong to the application.
`Item` is a command in the log and `Image` is a snapshot of the application state.
An image can also be a handle, such as a file name, if the host transfers large snapshots separately.

## Run a cluster in memory

This cluster appends text on three nodes.
Each host applies its output in order and the network is an array of messages.

```dx
(import log)
(import membership)
(import message)
(import node)
(import storage)
(import std/array)
(import std/iter)
(import std/option)
(import std/pair)
(import std/result)
(import std/text)

(type/alias Message (message/T text/T text/T))

(struct Host [(mut node (node/T text/T text/T)) (mut disk (storage/T text/T text/T)) (mut value text/T)])

(fn boot [(id i32/T)] Host
  (let/* [
    (members (match (membership/create (array/literal _ 1 2 3)) ((Some value) value) (_ (trap))))
    (disk ((storage/create text/T text/T) members ""))]
    (match (node/create (new node/Settings {:id seed id}) disk)
      ((Ok node) (new Host node disk ""))
      ((Err _) (trap)))))

(fn run [(host Host)] (array/T Message)
  (let [output next] (node/take (get host node))
    (do
      (set host node next)
      (match (get output save)
        ((Some save) (set host disk (storage/record (get host disk) save)))
        ((None) ()))
      (match (get output restore)
        ((Some {:image}) (set host value image))
        ((None) ()))
      (array/for-each (get output committed) (lambda [entry]
        (match (get entry payload)
          ((Command item) (set host value (text/format (get host value) item)))
          (_ ()))))
      (get output messages))))

(fn deliver [(hosts (array/T Host)) (messages (array/T Message))] unit/T
  (array/for-each messages (lambda [message]
    (let host (array/get hosts (- (get message to) 1))
      (do
        (set host node (node/step (get host node) message))
        (deliver hosts (run host)))))))

(fn tick [(hosts (array/T Host)) (count i32/T)] unit/T
  (iter/for-each (iter/range 0 count) (lambda [_]
    (array/for-each hosts (lambda [host]
      (do
        (set host node (node/tick (get host node)))
        (deliver hosts (run host))))))))

(test "three nodes agree on one command"
  (let hosts (array/map (array/literal _ 1 2 3) boot)
    (do
      (tick hosts 30)
      (match (array/find-map hosts (lambda [host]
        (match (node/propose (get host node) "hello")
          ((Ok [_ next]) (do (set host node next) (variant _ Some host)))
          ((Err _) (variant _ None)))))
        ((Some leader) (deliver hosts (run leader)))
        ((None) ()))
      (tick hosts 2)
      (array/all hosts (lambda [host] (text/= (get host value) "hello"))))))
```

## Connect a host

Keep the latest node in one place and route every event through it.

- Call `node/tick` at a steady interval.
  Ten ticks without a leader start an election by default, so choose an interval well above the round trip.
- Pass each received message to `node/step`.
- Call `node/take` after one or more events and carry out the output.

The order of the output is part of the protocol.

1. Write `save` durably as one atomic change.
2. Send `messages`.
3. Replace the application state with the image in `restore`.
4. Apply `committed` in order and skip `Blank` and `Configure` entries.
5. Answer `reads` and fail the requests in `cancelled`.

Finish one output before starting the next.
A host can accept more events while a write is in progress because their work appears in a later output.
A write that changes only the commit index needs no flush of its own.
After a crash, pass the stored state to `node/create`.
Never run two nodes with the same ID or restart a node after losing its storage.

The transport may lose, repeat, delay or reorder messages.
Raft trusts its members, so authenticate the connections.
Call `node/report-unreachable` after a failed send to stop sending ahead to that node.

## Handle requests

`propose`, `read`, `reconfigure` and `transfer` work on the leader.
Other nodes return `(NotLeader leader)` with the ID to redirect to if they know it.

`propose` returns the index and term of the command.
The command took effect when `committed` delivers an entry with the same index and term.
A different term at that index means that it was lost.
After a change of leader the outcome can stay unknown for a while, so give commands an ID if clients retry them.

`read` confirms that this node still leads by exchanging one round of heartbeats and writes nothing to the log.
Reads requested before the same `take` share the round.
IDs restart from zero with the node.

## Compact the log

The node keeps every entry since the last snapshot in memory.
Pass an applied index and the image of the state at that index to `node/compact`.
The next output saves the image and drops the entries.
A follower that needs a dropped entry receives the image.
Pass an earlier image instead of the newest to keep recent entries for followers that are slightly behind.

## Change the members

Start the new node from `(storage/create (membership/empty) image)` with the image that the founders used.
Call `reconfigure` with the node as a learner, wait until `node/acknowledged` is close to `node/last-index` and call it again with the node as a voter.
Any number of voters can change at once.
The cluster passes through a joint membership that needs both majorities and leaves it without another call.
A removed leader steps down once the change is committed.

## Replay a saved election offline

With the [collection toolchain](../../../README.md#find-a-package) on `PATH`, run these commands from the collection root.
They use the local simulation and standard library without fetching dependencies or granting access to a network, clock or storage service.

```sh
dx test --filter 'a saved election' incubator/protocol/raft/simulation.test.dx
dx test incubator/protocol/raft/simulation.test.dx
```

The first command replays the [saved witness](witness.dx) directly.
Version 1 starts with voters 1, 2 and 3, two idle hosts, empty logs and seed 0.
It uses the simulation settings of six election ticks, a batch size of three, a window of five and an installation timeout of 20 ticks.
The normal host saves and applies command 42 at index 2.
A test host deliberately applies it twice and trips the existing order check at event 220.
The injected fault belongs solely to the test host.

The second command also runs the recorder, the reduction checks and the original 30 randomized schedules of 4,000 steps with recovery after healing.
Each `Take` drains a real node and labels each emitted packet with that event's ID and its zero-based ordinal.
A delivery checks the actual sender, recipient, term and complete body against the saved packet before the host drops it or delivers it once or twice.
An unavailable packet or changed body makes the schedule invalid.
Replaying a refused proposal remains valid.
Version 1 accepts up to 256 events in increasing ID order and models only the vote and replication messages in this episode.

The recorder supplies 26 events.
With a budget of 256 additional replays, `shrink/trace` takes 48 attempts to retain 22 events with the same first failure.
Every single deletion from that witness loses the failure.
A one-attempt budget retains 25 events and makes no minimality claim.

## Design

The behavior follows the [Raft dissertation](https://github.com/ongardie/dissertation) and the implementations in [etcd](https://github.com/etcd-io/raft) and [TiKV](https://github.com/tikv/raft-rs).
Preliminary votes, leader leases against disruptive elections and the majority check are always on.
Reads always confirm leadership with a majority and never rely on clocks.
A membership applies as soon as it is appended, as in the dissertation, whereas etcd applies it with the committed entry.
The host redirects requests because nodes do not forward them.

The [simulation](simulation.test.dx) runs five nodes through message loss, repetition, reordering, partitions, crashes, compaction and membership changes.
It checks that each term has one leader, that all nodes apply the same history, that reads see earlier writes and that the cluster recovers.

In a [separate project](../../../README.md#try-a-package), use the directory `incubator/protocol/raft`.
With the dependency name `consensus`, import `consensus/node`.
