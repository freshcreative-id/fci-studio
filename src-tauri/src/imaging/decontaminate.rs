use rayon::prelude::*;

/// Multi-core parallel Photoshop-style edge color decontamination.
/// Replaces background color spill on semi-transparent fringes with nearest solid foreground pixels.
pub fn decontaminate_edges_rgba(data: &mut [u8], w: usize, h: usize) {
    if w == 0 || h == 0 || data.len() < w * h * 4 {
        return;
    }
    let src = data.to_vec();
    let radius: isize = 3;
    let wi = w as isize;
    let hi = h as isize;

    data.par_chunks_exact_mut(w * 4)
        .enumerate()
        .for_each(|(y, row_out)| {
            let yi = y as isize;
            let y_min = (yi - radius).max(0);
            let y_max = (yi + radius).min(hi - 1);

            for x in 0..w {
                let off = x * 4;
                let a = row_out[off + 3];
                if a == 0 || a >= 242 {
                    continue;
                }

                let xi = x as isize;
                let x_min = (xi - radius).max(0);
                let x_max = (xi + radius).min(wi - 1);

                let mut best_dist_sq = 999isize;
                let mut best_idx: Option<usize> = None;

                'outer: for ny in y_min..=y_max {
                    let dy = ny - yi;
                    let n_row = (ny as usize) * w;
                    for nx in x_min..=x_max {
                        let n_idx = (n_row + (nx as usize)) * 4;
                        if src[n_idx + 3] < 245 {
                            continue;
                        }
                        let dx = nx - xi;
                        let d2 = dx * dx + dy * dy;
                        if d2 < best_dist_sq {
                            best_dist_sq = d2;
                            best_idx = Some(n_idx);
                            if d2 <= 1 {
                                break 'outer;
                            }
                        }
                    }
                }

                if let Some(b_idx) = best_idx {
                    let weight = ((242.0 - a as f32) / 242.0) * 0.72;
                    let keep = 1.0 - weight;
                    row_out[off] = ((row_out[off] as f32) * keep + (src[b_idx] as f32) * weight + 0.5) as u8;
                    row_out[off + 1] =
                        ((row_out[off + 1] as f32) * keep + (src[b_idx + 1] as f32) * weight + 0.5) as u8;
                    row_out[off + 2] =
                        ((row_out[off + 2] as f32) * keep + (src[b_idx + 2] as f32) * weight + 0.5) as u8;
                }
            }
        });
}
