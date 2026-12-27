# Motion above a floor

[Motion](motion.dx) advances independent points under gravity in steps of 1/64 second.
Positions are in metres and velocities in metres per second.
Positive `y` points up.

```dx
(import motion)
(import std/array)

(test "a falling point rebounds at the floor"
  (let/* [
    (zero (f32/from-i32 0))
    (point (new motion/Body zero zero (f32/from-i32 64) (f32/from-i32 -1)))
    (state (motion/of-array (array/literal _ point)))
    (_ (motion/step state))
    (next (array/get (motion/snapshot state) 0))]
    (and (f32/= (get next x) (f32/from-i32 1))
      (f32/= (get next y) zero) (f32/< zero (get next vy)))))
```

`motion/of-array` copies the initial state.
`motion/step` updates it in place and `motion/snapshot` copies out the points in their original order.

In a [separate project](../../../README.md#try-a-package) with the dependency name `physics`, import `physics/motion`.
