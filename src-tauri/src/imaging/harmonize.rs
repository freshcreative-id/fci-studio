use rayon::prelude::*;
use std::sync::OnceLock;

const LINEAR_LUT_MAX: usize = 4096;
const LAB_F_LUT_MAX: usize = 4096;
const LAB_F_LUT_RANGE: f64 = 1.05;

struct ColorLuts {
    srgb_to_linear: [f64; 256],
    linear_to_srgb: Vec<u8>,
    lab_f: Vec<f64>,
}

static LUTS: OnceLock<ColorLuts> = OnceLock::new();

fn luts() -> &'static ColorLuts {
    LUTS.get_or_init(|| {
        let mut srgb_to_linear = [0.0f64; 256];
        for (i, slot) in srgb_to_linear.iter_mut().enumerate() {
            let v = i as f64 / 255.0;
            *slot = if v <= 0.04045 {
                v / 12.92
            } else {
                ((v + 0.055) / 1.055).powf(2.4)
            };
        }

        let mut linear_to_srgb = vec![0u8; LINEAR_LUT_MAX + 1];
        for (i, slot) in linear_to_srgb.iter_mut().enumerate() {
            let v = i as f64 / LINEAR_LUT_MAX as f64;
            let s = if v <= 0.0031308 {
                v * 12.92
            } else {
                1.055 * v.powf(1.0 / 2.4) - 0.055
            };
            *slot = (s * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
        }

        let scale = LAB_F_LUT_MAX as f64 / LAB_F_LUT_RANGE;
        let mut lab_f = vec![0.0f64; LAB_F_LUT_MAX + 1];
        for (i, slot) in lab_f.iter_mut().enumerate() {
            let t = i as f64 / scale;
            *slot = if t > 0.008856 {
                t.cbrt()
            } else {
                7.787 * t + 16.0 / 116.0
            };
        }

        ColorLuts {
            srgb_to_linear,
            linear_to_srgb,
            lab_f,
        }
    })
}

#[inline(always)]
fn lab_f(t: f64, luts: &ColorLuts) -> f64 {
    if t <= 0.0 {
        return 16.0 / 116.0;
    }
    if t >= LAB_F_LUT_RANGE {
        return t.cbrt();
    }
    let idx = ((t * (LAB_F_LUT_MAX as f64 / LAB_F_LUT_RANGE)) + 0.5) as usize;
    luts.lab_f[idx.min(LAB_F_LUT_MAX)]
}

#[inline(always)]
fn linear_to_srgb(v: f64, luts: &ColorLuts) -> u8 {
    if v <= 0.0 {
        return 0;
    }
    if v >= 1.0 {
        return 255;
    }
    let idx = (v * LINEAR_LUT_MAX as f64 + 0.5) as usize;
    luts.linear_to_srgb[idx.min(LINEAR_LUT_MAX)]
}

/// Multi-core parallel Reinhard Lab tone transfer + optional edge light-wrap.
pub fn apply_lab_harmonize_rgba(
    data: &mut [u8],
    w: usize,
    h: usize,
    mean_l: f64,
    scale_l: f64,
    delta_l: f64,
    delta_a: f64,
    delta_b: f64,
    alpha_blend: f64,
    wrap_sample: Option<(&[u8], usize, usize)>,
) {
    if w == 0 || h == 0 || data.len() < w * h * 4 {
        return;
    }
    let table = luts();
    let inv_alpha_blend = 1.0 - alpha_blend;

    data.par_chunks_exact_mut(w * 4)
        .enumerate()
        .for_each(|(y, row)| {
            let wrap_row_info = wrap_sample.map(|(bg, ww, wh)| {
                let by = (((y as f64) * (wh as f64 / h as f64)) as usize).min(wh.saturating_sub(1));
                (bg, ww, by * ww)
            });

            for x in 0..w {
                let off = x * 4;
                let a_alpha = row[off + 3];
                if a_alpha < 5 {
                    continue;
                }

                let r0 = row[off];
                let g0 = row[off + 1];
                let b0 = row[off + 2];

                let lr0 = table.srgb_to_linear[r0 as usize];
                let lg0 = table.srgb_to_linear[g0 as usize];
                let lb0 = table.srgb_to_linear[b0 as usize];

                let x0 = (0.4124564 * lr0 + 0.3575761 * lg0 + 0.1804375 * lb0) / 0.95047;
                let y0 = 0.2126729 * lr0 + 0.7151522 * lg0 + 0.072175 * lb0;
                let z0 = (0.0193339 * lr0 + 0.119192 * lg0 + 0.9503041 * lb0) / 1.08883;

                let fx0 = lab_f(x0, table);
                let fy0 = lab_f(y0, table);
                let fz0 = lab_f(z0, table);

                let l_val = 116.0 * fy0 - 16.0;
                let a_val = 500.0 * (fx0 - fy0);
                let b_val = 200.0 * (fy0 - fz0);

                let highlight_protect = if l_val > 98.0 {
                    (100.0 - l_val) / 2.0
                } else if l_val > 85.0 {
                    if delta_l < 0.0 {
                        ((100.0 - l_val) / 15.0).max(0.35)
                    } else {
                        ((100.0 - l_val) / 15.0).max(0.15)
                    }
                } else {
                    1.0
                };
                let l_protect = if l_val < 10.0 { l_val / 10.0 } else { highlight_protect };

                let n_l = (mean_l + (l_val - mean_l) * scale_l + delta_l * l_protect).clamp(0.0, 100.0);
                let n_a = a_val + delta_a * l_protect;
                let n_b = b_val + delta_b * l_protect;

                let fy1 = (n_l + 16.0) / 116.0;
                let fx1 = n_a / 500.0 + fy1;
                let fz1 = fy1 - n_b / 200.0;

                let fx3 = fx1 * fx1 * fx1;
                let fy3 = fy1 * fy1 * fy1;
                let fz3 = fz1 * fz1 * fz1;

                let x1 = 0.95047 * if fx3 > 0.008856 { fx3 } else { (fx1 - 16.0 / 116.0) / 7.787 };
                let y1 = if fy3 > 0.008856 { fy3 } else { (fy1 - 16.0 / 116.0) / 7.787 };
                let z1 = 1.08883 * if fz3 > 0.008856 { fz3 } else { (fz1 - 16.0 / 116.0) / 7.787 };

                let lr1 = 3.2404542 * x1 - 1.5371385 * y1 - 0.4985314 * z1;
                let lg1 = -0.969266 * x1 + 1.8760108 * y1 + 0.041556 * z1;
                let lb1 = 0.0556434 * x1 - 0.2040259 * y1 + 1.0572252 * z1;

                let (mut r_out, mut g_out, mut b_out) = if alpha_blend >= 1.0 {
                    (
                        linear_to_srgb(lr1, table),
                        linear_to_srgb(lg1, table),
                        linear_to_srgb(lb1, table),
                    )
                } else {
                    (
                        ((r0 as f64) * inv_alpha_blend + (linear_to_srgb(lr1, table) as f64) * alpha_blend + 0.5) as u8,
                        ((g0 as f64) * inv_alpha_blend + (linear_to_srgb(lg1, table) as f64) * alpha_blend + 0.5) as u8,
                        ((b0 as f64) * inv_alpha_blend + (linear_to_srgb(lb1, table) as f64) * alpha_blend + 0.5) as u8,
                    )
                };

                if a_alpha < 242 {
                    if let Some((bg, ww, b_row)) = wrap_row_info {
                        let bx = (((x as f64) * (ww as f64 / w as f64)) as usize).min(ww.saturating_sub(1));
                        let b_idx = (b_row + bx) * 4;
                        let wrap_weight = ((242.0 - a_alpha as f64) / 242.0) * 0.24;
                        let keep = 1.0 - wrap_weight;
                        r_out = ((r_out as f64) * keep + (bg[b_idx] as f64) * wrap_weight + 0.5) as u8;
                        g_out = ((g_out as f64) * keep + (bg[b_idx + 1] as f64) * wrap_weight + 0.5) as u8;
                        b_out = ((b_out as f64) * keep + (bg[b_idx + 2] as f64) * wrap_weight + 0.5) as u8;
                    }
                }

                row[off] = r_out;
                row[off + 1] = g_out;
                row[off + 2] = b_out;
            }
        });
}
