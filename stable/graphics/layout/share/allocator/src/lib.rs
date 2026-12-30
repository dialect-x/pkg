//! Allocates tracks from the exported Layout contract without using the dX implementation.

wit_bindgen::generate!({
    world: "allocator",
    path: "../../wit",
});

use exports::dx::layout::{
    axis,
    model::{Basis, Slot, Track},
};

struct Allocator;

impl axis::Guest for Allocator {
    /// Assigns one slot to each track in order.
    fn arrange(tracks: Vec<Track>, extent: i32, gap: i32) -> Vec<Slot> {
        allocate(&tracks, extent, gap)
    }
}

export!(Allocator);

// Round each cumulative share down and subtract the previous prefix.
fn divide(amount: i64, weights: &[i64]) -> impl Iterator<Item = i64> {
    let total: i64 = weights.iter().sum();
    let mut cumulative = 0i64;
    let mut previous = 0;
    weights.iter().map(move |weight| {
        cumulative += weight;
        let next = amount * cumulative / total;
        let grant = next - previous;
        previous = next;
        grant
    })
}

fn allocate(tracks: &[Track], extent: i32, gap: i32) -> Vec<Slot> {
    assert!((0..=16384).contains(&extent));
    assert!(gap >= 0 && tracks.len() <= 16384);
    for track in tracks {
        assert!(0 <= track.min && track.min <= track.max && track.max <= 16384);
        match &track.basis {
            Basis::Pixels(value) => assert!((0..=16384).contains(value)),
            Basis::Share(value) => assert!((1..=16384).contains(value)),
            Basis::Percent(value) => assert!((0..=1000).contains(value)),
        }
    }

    let gaps = tracks.len().saturating_sub(1) as i64;
    let between = i64::from(gap).min(i64::from(extent).checked_div(gaps).unwrap_or(0));
    let space = i64::from(extent) - between * gaps;
    let lower: Vec<i64> = tracks.iter().map(|t| i64::from(t.min)).collect();
    let mut sizes: Vec<i64> = tracks
        .iter()
        .map(|track| {
            let raw = match &track.basis {
                Basis::Pixels(value) => i64::from(*value),
                Basis::Share(_) => 0,
                Basis::Percent(value) => space * i64::from(*value) / 1000,
            };
            raw.clamp(i64::from(track.min), i64::from(track.max))
        })
        .collect();

    let required: i64 = lower.iter().sum();
    let preferred: i64 = sizes.iter().sum();
    if required > space {
        sizes = divide(space, &lower).collect();
    } else if preferred > space {
        let weights: Vec<i64> = sizes.iter().zip(&lower).map(|(s, min)| s - min).collect();
        sizes = divide(space - required, &weights)
            .zip(lower)
            .map(|(grant, minimum)| grant + minimum)
            .collect();
    } else if preferred < space {
        let mut weights: Vec<i64> = tracks
            .iter()
            .map(|t| match &t.basis {
                Basis::Share(w) if t.min < t.max => i64::from(*w),
                _ => 0,
            })
            .collect();
        let mut spare = space - preferred;
        while spare > 0 && weights.iter().any(|&w| w > 0) {
            for (i, grant) in divide(spare, &weights).enumerate() {
                let accepted = grant.min(i64::from(tracks[i].max) - sizes[i]);
                sizes[i] += accepted;
                spare -= accepted;
            }
            for (i, weight) in weights.iter_mut().enumerate() {
                if sizes[i] == i64::from(tracks[i].max) {
                    *weight = 0;
                }
            }
        }
    }

    let mut at = 0;
    sizes
        .into_iter()
        .map(|size| {
            let slot = Slot {
                at: at as i32,
                size: size as i32,
            };
            at += size + between;
            slot
        })
        .collect()
}
