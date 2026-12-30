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

/// True Kaiming He Fast Color (RGB) Guided Filter: computes linear coefficients on a 2x
/// subsampled grid (4x less RAM & 4x faster) and applies them at full 4K resolution.
fn guided_refine_alpha(data: &mut [u8], w: usize, h: usize) {
    let n = w * h;
    if n < 64 {
        return;
    }
    let sw = (w / 2).max(16);
    let sh = (h / 2).max(16);
    let sn = sw * sh;
    let radius = (sw.max(sh) / 768).clamp(2, 4);
    let eps = 0.0005f32;

    let mut r_sub = vec![0.0f32; sn];
    let mut g_sub = vec![0.0f32; sn];
    let mut b_sub = vec![0.0f32; sn];
    let mut p_sub = vec![0.0f32; sn];
    let inv255 = 1.0f32 / 255.0;

    for sy in 0..sh {
        let y = (sy * 2).min(h - 1);
        let row_in = y * w;
        let row_out = sy * sw;
        for sx in 0..sw {
            let x = (sx * 2).min(w - 1);
            let off = (row_in + x) * 4;
            let dst_i = row_out + sx;
            r_sub[dst_i] = data[off] as f32 * inv255;
            g_sub[dst_i] = data[off + 1] as f32 * inv255;
            b_sub[dst_i] = data[off + 2] as f32 * inv255;
            p_sub[dst_i] = data[off + 3] as f32 * inv255;
        }
    }

    let mean_r = box_blur_f32(&r_sub, sw, sh, radius);
    let mean_g = box_blur_f32(&g_sub, sw, sh, radius);
    let mean_b = box_blur_f32(&b_sub, sw, sh, radius);
    let mean_p = box_blur_f32(&p_sub, sw, sh, radius);

    let mut tmp = vec![0.0f32; sn];
    let mut mul_blur = |a: &[f32], b: &[f32]| -> Vec<f32> {
        tmp.par_iter_mut()
            .zip(a.par_iter().zip(b.par_iter()))
            .for_each(|(o, (&x, &y))| *o = x * y);
        box_blur_f32(&tmp, sw, sh, radius)
    };

    let mean_rr = mul_blur(&r_sub, &r_sub);
    let mean_rg = mul_blur(&r_sub, &g_sub);
    let mean_rb = mul_blur(&r_sub, &b_sub);
    let mean_gg = mul_blur(&g_sub, &g_sub);
    let mean_gb = mul_blur(&g_sub, &b_sub);
    let mean_bb = mul_blur(&b_sub, &b_sub);
    let mean_rp = mul_blur(&r_sub, &p_sub);
    let mean_gp = mul_blur(&g_sub, &p_sub);
    let mean_bp = mul_blur(&b_sub, &p_sub);
    drop(tmp);
    drop(r_sub);
    drop(g_sub);
    drop(b_sub);
    drop(p_sub);

    let mut ar_buf = vec![0.0f32; sn];
    let mut ag_buf = vec![0.0f32; sn];
    let mut ab_buf = vec![0.0f32; sn];
    let mut bb_buf = vec![0.0f32; sn];

    for i in 0..sn {
        let mr = mean_r[i];
        let mg = mean_g[i];
        let mb = mean_b[i];
        let mp = mean_p[i];

        let s_rr = (mean_rr[i] - mr * mr).max(0.0) + eps;
        let s_rg = mean_rg[i] - mr * mg;
        let s_rb = mean_rb[i] - mr * mb;
        let s_gg = (mean_gg[i] - mg * mg).max(0.0) + eps;
        let s_gb = mean_gb[i] - mg * mb;
        let s_bb = (mean_bb[i] - mb * mb).max(0.0) + eps;

        let c_rp = mean_rp[i] - mr * mp;
        let c_gp = mean_gp[i] - mg * mp;
        let c_bp = mean_bp[i] - mb * mp;

        let cof_rr = s_gg * s_bb - s_gb * s_gb;
        let cof_rg = s_gb * s_rb - s_rg * s_bb;
        let cof_rb = s_rg * s_gb - s_gg * s_rb;
        let cof_gg = s_rr * s_bb - s_rb * s_rb;
        let cof_gb = s_rb * s_rg - s_rr * s_gb;
        let cof_bb = s_rr * s_gg - s_rg * s_rg;

        let det = s_rr * cof_rr + s_rg * cof_rg + s_rb * cof_rb;
        if det > 1e-12 {
            let inv_det = 1.0 / det;
            let ar = (cof_rr * c_rp + cof_rg * c_gp + cof_rb * c_bp) * inv_det;
            let ag = (cof_rg * c_rp + cof_gg * c_gp + cof_gb * c_bp) * inv_det;
            let ab = (cof_rb * c_rp + cof_gb * c_gp + cof_bb * c_bp) * inv_det;
            ar_buf[i] = ar;
            ag_buf[i] = ag;
            ab_buf[i] = ab;
            bb_buf[i] = mp - (ar * mr + ag * mg + ab * mb);
        } else {
            bb_buf[i] = mp;
        }
    }

    drop(mean_rr);
    drop(mean_rg);
    drop(mean_rb);
    drop(mean_gg);
    drop(mean_gb);
    drop(mean_bb);
    drop(mean_rp);
    drop(mean_gp);
    drop(mean_bp);
    drop(mean_r);
    drop(mean_g);
    drop(mean_b);

    let mean_ar = box_blur_f32(&ar_buf, sw, sh, radius);
    let mean_ag = box_blur_f32(&ag_buf, sw, sh, radius);
    let mean_ab = box_blur_f32(&ab_buf, sw, sh, radius);
    let mean_b_coef = box_blur_f32(&bb_buf, sw, sh, radius);
    drop(ar_buf);
    drop(ag_buf);
    drop(ab_buf);
    drop(bb_buf);

    data.par_chunks_exact_mut(w * 4)
        .enumerate()
        .for_each(|(y, row_out)| {
            let sy_f = (y as f32 * 0.5).clamp(0.0, (sh - 1) as f32);
            let sy0 = sy_f as usize;
            let sy1 = (sy0 + 1).min(sh - 1);
            let wy = sy_f - sy0 as f32;
            let wy0 = 1.0 - wy;
            let r0 = sy0 * sw;
            let r1 = sy1 * sw;

            for x in 0..w {
                let off = x * 4;
                let orig_a = row_out[off + 3] as f32 * inv255;
                let sx_f = (x as f32 * 0.5).clamp(0.0, (sw - 1) as f32);
                let sx0 = sx_f as usize;
                let sx1 = (sx0 + 1).min(sw - 1);
                let wx = sx_f - sx0 as f32;
                let wx0 = 1.0 - wx;

                let i00 = r0 + sx0;
                let i01 = r0 + sx1;
                let i10 = r1 + sx0;
                let i11 = r1 + sx1;

                let bilerp = |buf: &[f32]| -> f32 {
                    (buf[i00] * wx0 + buf[i01] * wx) * wy0 + (buf[i10] * wx0 + buf[i11] * wx) * wy
                };

                let mp = bilerp(&mean_p);
                let mut a_f = orig_a;
                if (orig_a > 0.01 && orig_a < 0.99) || (mp > 0.02 && mp < 0.98) {
                    let rc = row_out[off] as f32 * inv255;
                    let gc = row_out[off + 1] as f32 * inv255;
                    let bc = row_out[off + 2] as f32 * inv255;
                    a_f = (bilerp(&mean_ar) * rc
                        + bilerp(&mean_ag) * gc
                        + bilerp(&mean_ab) * bc
                        + bilerp(&mean_b_coef))
                    .clamp(0.0, 1.0);
                }
                let a_u8 = (a_f * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
                row_out[off + 3] = if a_u8 <= 110 {
                    0
                } else if a_u8 >= 180 {
                    255
                } else {
                    (((a_u8 as f32 - 110.0) / (180.0 - 110.0)) * 255.0 + 0.5).clamp(0.0, 255.0)
                        as u8
                };
                if row_out[off + 3] == 0 {
                    row_out[off] = 0;
                    row_out[off + 1] = 0;
                    row_out[off + 2] = 0;
                }
            }
        });
}

/// Separable O(N) morphological alpha erosion ("Shift Edge inward") to strip 4K outer wall halos.
fn choke_alpha_inward(data: &mut [u8], w: usize, h: usize, radius: usize) {
    if radius == 0 || w == 0 || h == 0 {
        return;
    }
    let n = w * h;
    let mut horiz = vec![0u8; n];
    horiz
        .par_chunks_exact_mut(w)
        .enumerate()
        .for_each(|(y, out_row)| {
            let row_base = y * w * 4;
            for x in 0..w {
                let x0 = x.saturating_sub(radius);
                let x1 = (x + radius).min(w - 1);
                let mut m = 255u8;
                for nx in x0..=x1 {
                    let a = data[row_base + nx * 4 + 3];
                    if a < m {
                        m = a;
                        if m == 0 {
                            break;
                        }
                    }
                }
                out_row[x] = m;
            }
        });

    data.par_chunks_exact_mut(w * 4)
        .enumerate()
        .for_each(|(y, row_out)| {
            let y0 = y.saturating_sub(radius);
            let y1 = (y + radius).min(h - 1);
            for x in 0..w {
                let mut m = 255u8;
                for ny in y0..=y1 {
                    let a = horiz[ny * w + x];
                    if a < m {
                        m = a;
                        if m == 0 {
                            break;
                        }
                    }
                }
                let off = x * 4;
                row_out[off + 3] = m;
            }
        });
}

/// Multi-core parallel Photoshop-style edge refinement:
/// 1) Inward alpha choke (strips outer wall halo while keeping original RGB intact for Guided Filter)
/// 2) Fast Color (RGB) Guided Filter (smooths choke/448px notches & snaps to 4K color edge)
/// 3) Edge color decontamination (removes old background spill on fringes)
pub fn decontaminate_edges_rgba(data: &mut [u8], w: usize, h: usize) {
    if w == 0 || h == 0 || data.len() < w * h * 4 {
        return;
    }
    let choke_r = (w.max(h) / 2500).clamp(1, 2);
    choke_alpha_inward(data, w, h, choke_r);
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
