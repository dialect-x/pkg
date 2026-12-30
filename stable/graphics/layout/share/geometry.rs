//! Provides an independent implementation of the Layout hit test.

#![no_std]

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

fn inside(origin: i32, length: i32, coordinate: i32) -> bool {
    let offset = i64::from(coordinate) - i64::from(origin);
    0 <= offset && offset < i64::from(length)
}

/// Returns the canonical Boolean for a point inside the half-open rectangle.
#[unsafe(export_name = "dx:layout/geometry@0.1.0#contains")]
pub extern "C" fn contains(left: i32, top: i32, width: i32, height: i32, x: i32, y: i32) -> i32 {
    i32::from(inside(left, width, x) && inside(top, height, y))
}
