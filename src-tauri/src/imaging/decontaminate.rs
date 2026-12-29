use rayon::prelude::*;

/// Fast O(W*H) separable box filter using sliding window sums per row, then per column.
fn box_blur_f32(src: &[f32], w: usize, h: usize, radius: usize) -> Vec<f32> {
    let mut horiz = vec![0.0f32; w * h];
    let r = radius as isize;
    let wi = w as isize;

    horiz
        .par_chunks_exact_mut(w)
        .enumerate()
        .for_each(|(y, out_row)| {
            let row = &src[y * w..(y + 1) * w];
            let mut sum = 0.0f32;
            let mut count = 0usize;
            for x in 0..=(radius.min(w - 1)) {
                sum += row[x];
                count += 1;
            }
            for x in 0..w {
                out_row[x] = sum / count as f32;
                let add_x = x as isize + r + 1;
                let sub_x = x as isize - r;
                if add_x < wi {
                    sum += row[add_x as usize];
                    count += 1;
                }
                if sub_x >= 0 {
                    sum -= row[sub_x as usize];
                    count -= 1;
                }
            }
        });

    let mut dst = vec![0.0f32; w * h];
    let hi = h as isize;
    // Process columns in parallel chunks
    let col_results: Vec<Vec<f32>> = (0..w)
        .into_par_iter()
        .map(|x| {
            let mut col = vec![0.0f32; h];
            let mut sum = 0.0f32;
            let mut count = 0usize;
            for y in 0..=(radius.min(h - 1)) {
                sum += horiz[y * w + x];
                count += 1;
            }
            for y in 0..h {
                col[y] = sum / count as f32;
                let add_y = y as isize + r + 1;
                let sub_y = y as isize - r;
                if add_y < hi {
                    sum += horiz[(add_y as usize) * w + x];
                    count += 1;
                }
                if sub_y >= 0 {
                    sum -= horiz[(sub_y as usize) * w + x];
                    count -= 1;
                }
            }
            col
        })
        .collect();

    for (x, col) in col_results.into_iter().enumerate() {
        for y in 0..h {
            dst[y * w + x] = col[y];
        }
    }
    dst
}

/// Fast Guided Filter (Kaiming He) using full-res RGB luma as guidance to sharpen
/// upscaled 1024x1024 BEN2 alpha edges onto 4K hair/clothing boundaries (trimap-gated).
fn guided_refine_alpha(data: &mut [u8], w: usize, h: usize) {
    let n = w * h;
    if n < 64 {
        return;
    }
    let radius = (w.max(h) / 2048).clamp(1, 2);
    let eps = 0.0008f32;

    let mut guide = vec![0.0f32; n];
    let mut p = vec![0.0f32; n];
    guide
        .par_iter_mut()
        .zip(p.par_iter_mut())
        .enumerate()
        .for_each(|(i, (g_out, p_out))| {
            let off = i * 4;
            let luma = (0.299 * data[off] as f32
                + 0.587 * data[off + 1] as f32
                + 0.114 * data[off + 2] as f32)
                / 255.0;
            *g_out = luma;
            *p_out = data[off + 3] as f32 / 255.0;
        });

    let mean_i = box_blur_f32(&guide, w, h, radius);
    let mean_p = box_blur_f32(&p, w, h, radius);

    let mut prod = vec![0.0f32; n];
    prod.par_iter_mut()
        .zip(guide.par_iter())
        .for_each(|(o, &g)| *o = g * g);
    let mean_ii = box_blur_f32(&prod, w, h, radius);

    prod.par_iter_mut()
        .zip(guide.par_iter().zip(p.par_iter()))
        .for_each(|(o, (&g, &pv))| *o = g * pv);
    let mean_ip = box_blur_f32(&prod, w, h, radius);
    drop(prod);

    let mut a_buf = vec![0.0f32; n];
    let mut b_buf = vec![0.0f32; n];
    for i in 0..n {
        let var_i = (mean_ii[i] - mean_i[i] * mean_i[i]).max(0.0);
        let cov_ip = mean_ip[i] - mean_i[i] * mean_p[i];
        let a = cov_ip / (var_i + eps);
        let b = mean_p[i] - a * mean_i[i];
        a_buf[i] = a;
        b_buf[i] = b;
    }
    drop(mean_ii);
    drop(mean_ip);
    drop(mean_i);

    let mean_a = box_blur_f32(&a_buf, w, h, radius);
    let mean_b = box_blur_f32(&b_buf, w, h, radius);
    drop(a_buf);
    drop(b_buf);

    // Trimap-gated update: sharpen transition band & strip outer feather halo (< 45 -> 0)
    data.par_chunks_exact_mut(4)
        .enumerate()
        .for_each(|(i, px)| {
            let mp = mean_p[i];
            let orig_a = p[i];
            let mut a_f = orig_a;
            if (orig_a > 0.01 && orig_a < 0.99) || (mp > 0.02 && mp < 0.98) {
                a_f = (mean_a[i] * guide[i] + mean_b[i]).clamp(0.0, 1.0);
            }
            let a_u8 = (a_f * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
            px[3] = if a_u8 <= 28 {
                0
            } else if a_u8 >= 238 {
                255
            } else {
                (((a_u8 as f32 - 28.0) / (238.0 - 28.0)) * 255.0 + 0.5).clamp(0.0, 255.0) as u8
            };
        });
}

/// Multi-core parallel Photoshop-style edge refinement:
/// 1) Fast Guided Filter (full-res RGB guidance on transition band)
/// 2) Edge color decontamination (removes old background spill on fringes)
pub fn decontaminate_edges_rgba(data: &mut [u8], w: usize, h: usize) {
    if w == 0 || h == 0 || data.len() < w * h * 4 {
        return;
    }
    guided_refine_alpha(data, w, h);

    let src = data.to_vec();
    let radius: isize = (w.max(h) / 1024).clamp(3, 6) as isize;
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
                        if src[n_idx + 3] < 248 {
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
                    let weight = ((242.0 - a as f32) / 242.0) * 0.68;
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
