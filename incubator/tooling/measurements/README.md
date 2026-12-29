# Measurements

Use `sample` to report the 50th and 95th percentiles of nonnegative measurements in a common unit.
For example, a test runner can summarize elapsed times in milliseconds.

```dx
(import sample)
(import std/array)
(import std/f64)

(test "four durations use the second and fourth shortest times"
  (let times (array/literal _ (f64/literal 11.0) (f64/literal 2.25)
    (f64/literal 1.0) (f64/literal 4.0))
    (match (sample/summarize times)
      ((Some {samples 4 p50 median p95 high})
        (and (f64/= median (f64/literal 2.3)) (f64/= high (f64/literal 11.0))))
      (_ false))))
```

## Choosing the values

`sample/summarize` sorts a copy, counting duplicates and zeros.
For a fraction `p` and `n` samples, the nearest rank is `ceil(p × n)`, counting from one.
For an even number of samples this selects the lower middle value for p50.
With 20 observations, p95 selects the 19th.
The returned `Distribution` encodes as a JSON object with numeric fields `samples`, `p50` and `p95`.

Both `sample/summarize` and `sample/round` take `:places`, defaulting to one decimal place.
Use `:places 0` for whole units or `:places -1` for tens.
Rounding multiplies by a power of ten, rounds to the nearest integer with ties toward positive infinity, then divides by the same factor.
A tie is determined **after** scaling in binary floating point.
Decimal fractions can lose precision.

- `sample/summarize` returns `None` for empty input, negative or nonfinite measurements, an unrepresentable scale or a nonfinite result when rounding either percentile.
  Even a finite value can overflow during scaling.
  For example, `2.0` times `1e308` overflows.
- `sample/round` rounds one value.
  If the scale or result cannot be represented, it returns the original value.
  Validate the input separately if it comes from an untrusted source.

## Try it

Run the tests and the example from the repository root with [the collection toolchain](../../../README.md#find-a-package).

```sh
dx test incubator/tooling/measurements
dx test incubator/tooling/measurements/README.md
```

Follow the [Git pin example](../../../README.md#try-a-package) with the directory `incubator/tooling/measurements`.
For a dependency named `measurements`, import `measurements/sample`.
