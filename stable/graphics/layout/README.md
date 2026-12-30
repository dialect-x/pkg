# Integer layout

Split a rectangle once and use the same bounds for placement, clipping and point queries.
An integer unit can represent a column, a pixel or another fixed length.
Use the same unit for coordinates, extents, gaps and limits.

## A row of three boxes

In this directory the module is named `layout`.
From [a separate project](../../../README.md#try-a-package) using the prefix `ui`, change the import to `(import ui/layout :as l)`.

```dx
(import layout :as l)
(import std/array)

(test "the middle box gets two shares and excludes both gaps"
  (let/* [
    (bounds (new l/Box 6 4 31 3))
    (tracks (array/literal _ (l/share 1) (l/share 2) (l/share 1)))
    (boxes (l/stack bounds true tracks 1))
    (middle (array/get boxes 1))]
    (and (= (get middle x) 14) (= (get middle width) 14)
      (! (l/contains middle 13 4)) (l/contains middle 14 4)
      (l/contains middle 27 6) (! (l/contains middle 28 6)))))
```

Two one-unit gaps leave 29 units.
The three cumulative lengths round down to 7, 21 and 29.
The resulting widths are 7, 14 and 8.

| Track | Horizontal interval | Vertical interval |
| --- | --- | --- |
| First | [6, 13) | [4, 7) |
| Middle | [14, 28) | [4, 7) |
| Last | [29, 37) | [4, 7) |

## Rectangles

`Box` stores `x`, `y`, `width` and `height` as signed 32-bit integers.
Coordinates increase to the right and down.
`contains box x y` includes the left and top edges and excludes the right and bottom edges.
A nonpositive extent makes the box empty.
`intersect a b` starts at the greater origin on each axis and gives disjoint or touching intervals zero length.
Both operations work at the signed coordinate limits even when a far edge falls beyond the largest coordinate.

## Test a point through Wasm

Use [Layout directly](#a-row-of-three-boxes) for the complete dX API.
The [point test contract](wit/world-provider.wit) offers a single operation to Wasm hosts.
The [implementation](wasm.dx) constructs a `Box` and delegates to the same `layout/contains` used by dX callers.
Its six signed arguments are left, top, width, height, x and y.

With [the collection toolchain](../../../README.md#find-a-package), wasm-tools and Wasmtime 48, run these commands in this directory.

```sh
dx deps --wit --target provider --check-contract
dx deps --wit --target provider --check-adapters wasm
dx build --target provider -o layout.wasm
dx deps --wit --target provider --check-component layout.wasm
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke 'contains(-3,7,9,4,5,10)' layout.wasm
```

The call returns `true`.
The right edge at x = 6 and the bottom edge at y = 11 are outside.
A component client can import `dx:layout/geometry@0.1.0` from the package's `wit/` directory.
In a dX client, add `(depend ui)` inside the target's `world` when `ui` names this dependency.

Run [`bash tools/test-component.sh`](tools/test-component.sh) to check the boundary cases.
The script builds a client that uses the dX module to arrange [three boxes](#a-row-of-three-boxes) and the Wasm interface to locate a point.
The client returns a zero-based index or `-1` for a gap or a point outside the row.
For example, `pick(13,5)` misses all three boxes and `pick(14,5)` selects the middle one.

The script links the client with `dx compose client.wasm --with layout.wasm -o linked.wasm`.
Add `--rust` to build an [independent implementation](share/geometry.rs) and compare both component interfaces and results.
This requires a Rust compiler supporting the 2024 edition with the `wasm32-unknown-unknown` target installed.

Both providers satisfy the [same contract](https://github.com/dialect-x/dx/blob/v0.25.0/docs/guide/library.md) and run with identical client bytes.
The contract check catches a stale signature and the calls check how each provider handles the edges.
After editing the public signature in `wasm.dx`, use `--print-contract` to preview the change and `--write-contract` to publish the updated file locally.
Regenerate the [bindings](adapter.dx) with `dx deps --wit --target provider --write-adapters wasm` and repeat the component tests.

## Allocate tracks through Wasm

The `allocator` target exposes [the same track model](layout.dx) as the dX API.
Its [Wasm module](allocator/wasm.dx) selects `Basis`, `Track` and `Slot` with `export/type`.
The [contract](wit/world-allocator.wit) gives the types to `dx:layout/model@0.1.0` and exports `arrange` through `dx:layout/axis@0.1.0`.
A dX caller can still use `stack`, `intersect` and the track constructors directly.

With the [collection toolchain](../../../README.md#find-a-package), wasm-tools and Wasmtime 48, run the following in this directory.

```sh
out=$(mktemp -d)
dx deps --wit --target allocator --check-contract --adapters
dx build --target allocator -o "$out/slots.wasm"
dx deps --wit --target allocator --check-component "$out/slots.wasm"
row='arrange([{basis: pixels(10), min: 0, max: 100}, {basis: percent(500), min: 0, max: 100}, {basis: share(1), min: 0, max: 100}], 100, 2)'
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke "$row" "$out/slots.wasm"
```

Two gaps leave 96 units.
The first track takes 10 and the second takes half the available length.
The third takes the remaining 38 units.

```text
[{at: 0, size: 10}, {at: 12, size: 48}, {at: 62, size: 38}]
```

After changing the model, preview the WIT with `dx deps --wit --target allocator --print-contract --docs`.
Use `dx deps --wit --target allocator --write-contract --adapters` to regenerate the contract and bindings together.
The [point test](#test-a-point-through-wasm) keeps its previous interface.

### Replace the allocator with Rust

Run [the check](tools/test-allocator.sh) from the collection with `bash tools/test-allocator.sh`.
The [client](tools/axis-client.dx.in) compares every slot returned across the Wasm boundary with `layout/arrange` for 1,027 layouts.
It exercises zero space, capped shares and 16,384 tracks and checks that a larger request traps.
Add `--rust` to run the same compiled client with the [Rust implementation](share/allocator/src/lib.rs).
This requires Cargo, a Rust compiler supporting the 2024 edition and the `wasm32-unknown-unknown` target.
The first build needs the crates pinned in [Cargo.lock](share/allocator/Cargo.lock).

To try the replacement on its own, continue in the same shell.

```sh
cargo build --manifest-path share/allocator/Cargo.toml --locked --release \
  --target wasm32-unknown-unknown --target-dir "$out/build"
wasm-tools component new "$out/build/wasm32-unknown-unknown/release/axis_provider.wasm" -o "$out/rust.wasm"
dx deps --wit --target allocator --check-component "$out/rust.wasm"
wasmtime run -W gc=y,function-references=y,tail-call=y --invoke "$row" "$out/rust.wasm"
```

Expect the same three slots.
Where dX carries a remainder from track to track, Rust computes consecutive cumulative shares with 64-bit integers.
A change in rounding can pass the interface check and give the wrong answer, so run the client after changing an implementation.

If a project [pins Layout](../../../README.md#try-a-package) as `ui`, run `dx fetch --locked --unpack ui copy` from that project.
The copy contains the dX modules, both WIT worlds and the Rust sources.
Run the two build examples from `copy` after reviewing those files.
To use Cargo offline, fetch the locked crates on the build machine before disconnecting.
The dX lock covers the sources in this package and Cargo verifies the separate crate downloads.

## Tracks

`arrange tracks extent gap` returns one `Slot` per track.
Its `at` is relative to zero and `size` is the assigned length.
`stack box horizontal tracks gap` translates the slots by the box origin and preserves the other axis.
Pass `true` for a row or `false` for a column.
Both functions leave the input tracks unchanged.

| Constructor | Meaning | Accepted values |
| --- | --- | --- |
| `pixels n` | Preferred length in the chosen unit | 0 to 16384 |
| `percent n` | Thousandths of the length after gaps, rounded down, so `percent 250` requests 25% | 0 to 1000 |
| `share n` | Relative weight of surplus space | 1 to 16384 |
| `limit track low high` | Replace the inclusive bounds, initially 0 and 16384 | 0 ≤ low ≤ high ≤ 16384 |

1. Reserve equal gaps between adjacent tracks.
   Reduce the gap if necessary to the largest integer that fits.
2. Clamp each fixed or percentage length to its limits.
   Start a weighted track at its minimum.
3. If the minima exceed the available length, divide that length in proportion to the minima.
   Otherwise, if the preferred lengths exceed it, keep the minima and divide the rest in proportion to each track's requested excess.
4. If space remains, distribute it among weighted tracks that can grow.
   Keep the assigned lengths and distribute only the excess over a maximum in the next pass.
   For example, three equal shares of 7 receive 2, 2 and 3.
   Capping the first at 1 leaves one unit for the other two, so the final lengths are 1, 2 and 4.
   Leave spare space at the end if no track can grow.

Each proportional pass rounds down the share of the cumulative weight at every boundary.
This assigns the last unit deterministically without introducing extra gaps.
The allocator uses linear scratch space and a linear pass per round.
Every round that returns excess removes at least one track from further growth, so an upper bound for n tracks is O(n²) time.

## Limits

The distributed extent and track count each range from 0 to 16384 inclusive.
A gap may be any nonnegative signed 32-bit integer.
Empty input returns an empty array.
Track constructors store their arguments.
`arrange` and `stack` validate them when allocating and trap on an invalid track, extent, gap or count.
`stack` also traps if a translated slot origin would exceed the signed coordinate range.

Run `dx test layout.test.dx README.md` here to check the [tests](layout.test.dx) and the example.
The [implementation](layout.dx) imports only `std/array`.
