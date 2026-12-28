# Runtime

[Runtime](runtime.dx) applies messages to a model and tracks the commands and subscriptions that result.
It depends only on the dX standard library.
A test or a host can deliver completions and advance time explicitly.

[History](history.dx) keeps a bounded sequence of immutable values.
Provide the comparison that determines whether an edit belongs in the history.

```dx
(import history)

(test "undo a single committed change"
  (let edited (history/record (history/create 20 5) 25 (lambda [a b] (= a b)))
    (let earlier (history/undo edited)
      (and (= (history/value earlier) 20)
        (history/can-redo earlier)
        (= (history/value (history/redo earlier)) 25)))))
```

[Effect](effect.dx) describes work to pass to the host.
[Document](document.dx) serializes writes against a revision and reports conflicts.
The application decides how to handle changed content.
These modules grant no storage access on their own.

Run `dx test .` and `dx test --markdown .` in this directory.
