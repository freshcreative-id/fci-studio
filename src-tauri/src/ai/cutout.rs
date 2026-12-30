use ort::environment::Environment;
use ort::ep::CPU;
use ort::session::{builder::GraphOptimizationLevel, Session};
use ort::value::Tensor;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Instant;
use tokio::sync::Mutex;

const INPUT_SIZE: usize = 1024;
const MATTING_SIZE: usize = 448;
const DEPTH_SIZE: usize = 518;
const BACKBONE_FILE: &str = "withoutbg-open-weights-backbone.onnx";
const COARSE_FILE: &str = "withoutbg-open-weights.onnx";

static ORT_ENV: OnceLock<Environment> = OnceLock::new();

pub(crate) fn ort_env() -> Result<&'static Environment, String> {
    if let Some(env) = ORT_ENV.get() {
        return Ok(env);
    }
    let env = ort::init()
        .with_name("fci-studio")
        .build()
        .map_err(|e| e.to_string())?;
    let _ = ORT_ENV.set(env);
    ORT_ENV
        .get()
        .ok_or_else(|| "Failed to init ORT environment".to_string())
}

pub struct CutoutEngine {
    inner: Mutex<CutoutInner>,
}

struct CutoutInner {
    last_used: Instant,
    cpu_threads: usize,
    model_dir: Option<PathBuf>,
}

impl CutoutEngine {
    pub fn new(total_ram_gb: f64, cpu_cores: usize, model_dir: Option<PathBuf>) -> Self {
        let is_very_low_ram = total_ram_gb <= 5.5;
        let is_low_ram = total_ram_gb <= 10.5;
        let max_threads = if is_very_low_ram {
            2
        } else if is_low_ram {
            3
        } else {
            4
        };
        let cpu_threads = (cpu_cores / 2).clamp(2, max_threads);

        Self {
            inner: Mutex::new(CutoutInner {
                last_used: Instant::now(),
                cpu_threads,
                model_dir,
            }),
        }
    }

    pub fn set_model_dir(&self, dir: PathBuf) {
        if let Ok(mut guard) = self.inner.try_lock() {
            guard.model_dir = Some(dir);
        }
    }

    pub async fn maybe_unload_idle(&self) {}

    fn build_cpu_session(model_path: &Path, cpu_threads: usize) -> Result<Session, String> {
        let env = ort_env()?;
        let mut builder = Session::builder(env)
            .map_err(|e| e.to_string())?
            .with_optimization_level(GraphOptimizationLevel::Level1)
            .map_err(|e| e.to_string())?
            .with_parallel_execution(false)
            .map_err(|e| e.to_string())?
            .with_memory_pattern(false)
            .map_err(|e| e.to_string())?
            .with_config_entry("session.disable_prepacking", "1")
            .map_err(|e| e.to_string())?
            .with_config_entry("session.intra_op.allow_spinning", "0")
            .map_err(|e| e.to_string())?
            .with_execution_providers([CPU::default().with_arena_allocator(false).build()])
            .map_err(|e| e.to_string())?
            .with_intra_threads(cpu_threads)
            .map_err(|e| e.to_string())?
            .with_inter_threads(1)
            .map_err(|e| e.to_string())?;
        builder.commit_from_file(model_path).map_err(|e| e.to_string())
    }

    fn extract_f32_tensor(
        outputs: &ort::session::SessionOutputs<'_>,
        name: &str,
    ) -> Result<(Vec<usize>, Vec<f32>), String> {
        let (shape, data) = outputs[name]
            .try_extract_tensor::<f32>()
            .map_err(|e| e.to_string())?;
        let dims: Vec<usize> = shape.iter().map(|&d| d as usize).collect();
        Ok((dims, data.to_vec()))
    }

    pub async fn infer_mask(&self, rgb_bytes: &[u8]) -> Result<Vec<u8>, String> {
        let expected_bytes = INPUT_SIZE * INPUT_SIZE * 3;
        if rgb_bytes.len() != expected_bytes {
            return Err(format!(
                "Expected {} RGB bytes, got {}",
                expected_bytes,
                rgb_bytes.len()
            ));
        }

        let rgb_matting = resize_rgb_bilinear_nchw(rgb_bytes, INPUT_SIZE, INPUT_SIZE, MATTING_SIZE);
        let rgb_depth = resize_rgb_bilinear_nchw(rgb_bytes, INPUT_SIZE, INPUT_SIZE, DEPTH_SIZE);

        let mut guard = self.inner.lock().await;
        let model_dir = guard
            .model_dir
            .clone()
            .ok_or_else(|| "Missing withoutBG model directory".to_string())?;
        let backbone_path = model_dir.join(BACKBONE_FILE);
        let coarse_path = model_dir.join(COARSE_FILE);
        if !backbone_path.exists() {
            return Err(format!(
                "Missing cutout backbone model at {}",
                backbone_path.display()
            ));
        }
        if !coarse_path.exists() {
            return Err(format!(
                "Missing cutout coarse model at {}",
                coarse_path.display()
            ));
        }

        let cpu_threads = guard.cpu_threads;

        let (f0, f1, f2, f3) = {
            let mut backbone_sess = Self::build_cpu_session(&backbone_path, cpu_threads)?;
            let matting_tensor = Tensor::from_array((
                [1usize, 3, MATTING_SIZE, MATTING_SIZE],
                rgb_matting.clone(),
            ))
            .map_err(|e| e.to_string())?;
            let outputs = backbone_sess
                .run(ort::inputs!["rgb_matting" => matting_tensor])
                .map_err(|e| e.to_string())?;
            let f0 = Self::extract_f32_tensor(&outputs, "f0")?;
            let f1 = Self::extract_f32_tensor(&outputs, "f1")?;
            let f2 = Self::extract_f32_tensor(&outputs, "f2")?;
            let f3 = Self::extract_f32_tensor(&outputs, "f3")?;
            drop(outputs);
            drop(backbone_sess);
            (f0, f1, f2, f3)
        };

        let coarse_alpha = {
            let mut coarse_sess = Self::build_cpu_session(&coarse_path, cpu_threads)?;
            let t_depth = Tensor::from_array(([1usize, 3, DEPTH_SIZE, DEPTH_SIZE], rgb_depth))
                .map_err(|e| e.to_string())?;
            let t_matting =
                Tensor::from_array(([1usize, 3, MATTING_SIZE, MATTING_SIZE], rgb_matting))
                    .map_err(|e| e.to_string())?;
            let t_f0 = Tensor::from_array(f0).map_err(|e| e.to_string())?;
            let t_f1 = Tensor::from_array(f1).map_err(|e| e.to_string())?;
            let t_f2 = Tensor::from_array(f2).map_err(|e| e.to_string())?;
            let t_f3 = Tensor::from_array(f3).map_err(|e| e.to_string())?;

            let outputs = coarse_sess
                .run(ort::inputs![
                    "rgb_depth" => t_depth,
                    "rgb_matting" => t_matting,
                    "f0" => t_f0,
                    "f1" => t_f1,
                    "f2" => t_f2,
                    "f3" => t_f3,
                ])
                .map_err(|e| e.to_string())?;
            let (_, alpha_slice) = outputs["coarse_alpha"]
                .try_extract_tensor::<f32>()
                .map_err(|e| e.to_string())?;
            let alpha_vec = alpha_slice.to_vec();
            drop(outputs);
            drop(coarse_sess);
            alpha_vec
        };

        guard.last_used = Instant::now();

        if coarse_alpha.len() < MATTING_SIZE * MATTING_SIZE {
            return Err(format!(
                "Unexpected coarse_alpha length: {}",
                coarse_alpha.len()
            ));
        }

        Ok(upsample_alpha_bilinear_u8(
            &coarse_alpha[..MATTING_SIZE * MATTING_SIZE],
            MATTING_SIZE,
            MATTING_SIZE,
            INPUT_SIZE,
            INPUT_SIZE,
        ))
    }
}

fn bilinear_axis(src: usize, dst: usize) -> Vec<(usize, usize, f32)> {
    let scale = src as f32 / dst as f32;
    (0..dst)
        .map(|i| {
            let pos = ((i as f32 + 0.5) * scale - 0.5).max(0.0);
            let i0 = (pos as usize).min(src - 1);
            let i1 = (i0 + 1).min(src - 1);
            let w = (pos - i0 as f32).clamp(0.0, 1.0);
            (i0, i1, w)
        })
        .collect()
}

fn resize_rgb_bilinear_nchw(
    rgb_bytes: &[u8],
    src_w: usize,
    src_h: usize,
    dst_size: usize,
) -> Vec<f32> {
    let ys = bilinear_axis(src_h, dst_size);
    let xs = bilinear_axis(src_w, dst_size);
    let plane = dst_size * dst_size;
    let mut out = vec![0.0f32; 3 * plane];
    let inv255 = 1.0f32 / 255.0;

    for (dy, &(y0, y1, wy)) in ys.iter().enumerate() {
        let row0 = y0 * src_w * 3;
        let row1 = y1 * src_w * 3;
        let wy0 = 1.0 - wy;
        let out_row = dy * dst_size;

        for (dx, &(x0, x1, wx)) in xs.iter().enumerate() {
            let wx0 = 1.0 - wx;
            let p00 = row0 + x0 * 3;
            let p01 = row0 + x1 * 3;
            let p10 = row1 + x0 * 3;
            let p11 = row1 + x1 * 3;
            let dst_idx = out_row + dx;

            for c in 0..3 {
                let top = rgb_bytes[p00 + c] as f32 * wx0 + rgb_bytes[p01 + c] as f32 * wx;
                let bot = rgb_bytes[p10 + c] as f32 * wx0 + rgb_bytes[p11 + c] as f32 * wx;
                out[c * plane + dst_idx] = (top * wy0 + bot * wy) * inv255;
            }
        }
    }
    out
}

fn upsample_alpha_bilinear_u8(
    src: &[f32],
    src_w: usize,
    src_h: usize,
    dst_w: usize,
    dst_h: usize,
) -> Vec<u8> {
    let ys = bilinear_axis(src_h, dst_h);
    let xs = bilinear_axis(src_w, dst_w);
    let mut out = vec![0u8; dst_w * dst_h];

    for (dy, &(y0, y1, wy)) in ys.iter().enumerate() {
        let row0 = y0 * src_w;
        let row1 = y1 * src_w;
        let wy0 = 1.0 - wy;
        let out_row = dy * dst_w;

        for (dx, &(x0, x1, wx)) in xs.iter().enumerate() {
            let wx0 = 1.0 - wx;
            let top = src[row0 + x0] * wx0 + src[row0 + x1] * wx;
            let bot = src[row1 + x0] * wx0 + src[row1 + x1] * wx;
            let val = (top * wy0 + bot * wy).clamp(0.0, 1.0);
            out[out_row + dx] = (val * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
        }
    }
    out
}
