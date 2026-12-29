use crate::ai::cutout::ort_env;
use ort::ep::CPU;
use ort::session::{builder::GraphOptimizationLevel, Session};
use ort::value::Tensor;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

const SAM_SIZE: usize = 1024;
const MEAN: [f32; 3] = [0.485, 0.456, 0.406];
const STD: [f32; 3] = [0.229, 0.224, 0.225];

struct CachedEmbeddings {
    key: String,
    emb0: Vec<f32>, // [1, 32, 256, 256]
    emb1: Vec<f32>, // [1, 64, 128, 128]
    emb2: Vec<f32>, // [1, 256, 64, 64]
}

pub struct Sam2Engine {
    inner: Mutex<Sam2Inner>,
}

struct Sam2Inner {
    sam2_dir: Option<PathBuf>,
    decoder: Option<Session>,
    cached: Option<CachedEmbeddings>,
    last_used: Instant,
    cpu_threads: usize,
}

impl Sam2Engine {
    pub fn new(total_ram_gb: f64, cpu_cores: usize, sam2_dir: Option<PathBuf>) -> Self {
        let max_threads = if total_ram_gb <= 6.0 { 2 } else { 4 };
        let cpu_threads = (cpu_cores / 2).clamp(2, max_threads);
        Self {
            inner: Mutex::new(Sam2Inner {
                sam2_dir,
                decoder: None,
                cached: None,
                last_used: Instant::now(),
                cpu_threads,
            }),
        }
    }

    pub fn set_dir(&self, dir: PathBuf) {
        if let Ok(mut guard) = self.inner.try_lock() {
            guard.sam2_dir = Some(dir);
        }
    }

    pub fn unload_sync(&self) {
        if let Ok(mut guard) = self.inner.try_lock() {
            guard.decoder = None;
            guard.cached = None;
        }
    }

    pub async fn unload(&self) {
        let mut guard = self.inner.lock().await;
        guard.decoder = None;
        guard.cached = None;
    }

    pub async fn maybe_unload_idle(&self) {
        let mut guard = self.inner.lock().await;
        if (guard.decoder.is_some() || guard.cached.is_some())
            && guard.last_used.elapsed() >= Duration::from_secs(30)
        {
            guard.decoder = None;
            guard.cached = None;
        }
    }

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

    pub async fn predict_prompt(
        &self,
        image_key: &str,
        rgb_bytes: &[u8],
        point: Option<(f32, f32)>,
        bbox: Option<(f32, f32, f32, f32)>,
    ) -> Result<Vec<u8>, String> {
        let mut guard = self.inner.lock().await;
        let sam2_dir = guard
            .sam2_dir
            .clone()
            .ok_or_else(|| "SAM 2.1 model directory not configured".to_string())?;

        let needs_encode = guard
            .cached
            .as_ref()
            .map(|c| c.key != image_key)
            .unwrap_or(true);

        if needs_encode {
            let pixel_count = SAM_SIZE * SAM_SIZE;
            if rgb_bytes.len() != pixel_count * 3 {
                return Err(format!(
                    "Expected {} RGB bytes for SAM2, got {}",
                    pixel_count * 3,
                    rgb_bytes.len()
                ));
            }
            let mut tensor_data = vec![0.0f32; 3 * pixel_count];
            let inv255 = 1.0f32 / 255.0;
            let inv_std = [1.0 / STD[0], 1.0 / STD[1], 1.0 / STD[2]];
            for i in 0..pixel_count {
                let p = i * 3;
                tensor_data[i] = (rgb_bytes[p] as f32 * inv255 - MEAN[0]) * inv_std[0];
                tensor_data[pixel_count + i] =
                    (rgb_bytes[p + 1] as f32 * inv255 - MEAN[1]) * inv_std[1];
                tensor_data[2 * pixel_count + i] =
                    (rgb_bytes[p + 2] as f32 * inv255 - MEAN[2]) * inv_std[2];
            }

            let enc_path = sam2_dir.join("vision_encoder.onnx");
            if !enc_path.exists() {
                return Err(format!("Missing SAM2 encoder at {}", enc_path.display()));
            }
            let mut enc = Self::build_cpu_session(&enc_path, guard.cpu_threads)?;
            let input_tensor =
                Tensor::from_array(([1usize, 3, SAM_SIZE, SAM_SIZE], tensor_data))
                    .map_err(|e| e.to_string())?;
            let outputs = enc
                .run(ort::inputs!["pixel_values" => input_tensor])
                .map_err(|e| e.to_string())?;

            let (_, e0) = outputs["image_embeddings.0"]
                .try_extract_tensor::<f32>()
                .map_err(|e| e.to_string())?;
            let (_, e1) = outputs["image_embeddings.1"]
                .try_extract_tensor::<f32>()
                .map_err(|e| e.to_string())?;
            let (_, e2) = outputs["image_embeddings.2"]
                .try_extract_tensor::<f32>()
                .map_err(|e| e.to_string())?;

            guard.cached = Some(CachedEmbeddings {
                key: image_key.to_string(),
                emb0: e0.to_vec(),
                emb1: e1.to_vec(),
                emb2: e2.to_vec(),
            });
            // Drop encoder immediately so its ~128MB weights + activations are freed right away
            drop(outputs);
            drop(enc);
        }

        if guard.decoder.is_none() {
            let dec_path = sam2_dir.join("prompt_encoder_mask_decoder.onnx");
            if !dec_path.exists() {
                return Err(format!("Missing SAM2 decoder at {}", dec_path.display()));
            }
            guard.decoder = Some(Self::build_cpu_session(&dec_path, guard.cpu_threads)?);
        }

        let (t_points, t_labels, t_boxes) = if let Some((min_x, min_y, max_x, max_y)) = bbox {
            let x1 = (min_x.clamp(0.0, 1.0) * SAM_SIZE as f32).clamp(0.0, (SAM_SIZE - 2) as f32);
            let y1 = (min_y.clamp(0.0, 1.0) * SAM_SIZE as f32).clamp(0.0, (SAM_SIZE - 2) as f32);
            let x2 = (max_x.clamp(0.0, 1.0) * SAM_SIZE as f32).clamp(x1 + 1.0, SAM_SIZE as f32);
            let y2 = (max_y.clamp(0.0, 1.0) * SAM_SIZE as f32).clamp(y1 + 1.0, SAM_SIZE as f32);
            let cx = (x1 + x2) * 0.5;
            let cy = (y1 + y2) * 0.5;
            (
                Tensor::from_array(([1usize, 1, 1, 2], vec![cx, cy])).map_err(|e| e.to_string())?,
                Tensor::from_array(([1usize, 1, 1], vec![1i64])).map_err(|e| e.to_string())?,
                Tensor::from_array(([1usize, 1, 4], vec![x1, y1, x2, y2])).map_err(|e| e.to_string())?,
            )
        } else if let Some((px, py)) = point {
            let sx = (px.clamp(0.0, 1.0) * SAM_SIZE as f32).clamp(0.0, (SAM_SIZE - 1) as f32);
            let sy = (py.clamp(0.0, 1.0) * SAM_SIZE as f32).clamp(0.0, (SAM_SIZE - 1) as f32);
            (
                Tensor::from_array(([1usize, 1, 1, 2], vec![sx, sy])).map_err(|e| e.to_string())?,
                Tensor::from_array(([1usize, 1, 1], vec![1i64])).map_err(|e| e.to_string())?,
                Tensor::from_array(([1usize, 0, 4], Vec::<f32>::new())).map_err(|e| e.to_string())?,
            )
        } else {
            return Err("SAM2 requires a point or bounding box prompt".to_string());
        };

        let (emb0, emb1, emb2) = {
            let c = guard
                .cached
                .as_ref()
                .ok_or_else(|| "Missing SAM2 cached embeddings".to_string())?;
            (c.emb0.clone(), c.emb1.clone(), c.emb2.clone())
        };

        let t_e0 = Tensor::from_array(([1usize, 32, 256, 256], emb0)).map_err(|e| e.to_string())?;
        let t_e1 = Tensor::from_array(([1usize, 64, 128, 128], emb1)).map_err(|e| e.to_string())?;
        let t_e2 = Tensor::from_array(([1usize, 256, 64, 64], emb2)).map_err(|e| e.to_string())?;

        let dec = guard
            .decoder
            .as_mut()
            .ok_or_else(|| "SAM2 decoder unavailable".to_string())?;
        let dec_out = dec
            .run(ort::inputs![
                "input_points" => t_points,
                "input_labels" => t_labels,
                "input_boxes" => t_boxes,
                "image_embeddings.0" => t_e0,
                "image_embeddings.1" => t_e1,
                "image_embeddings.2" => t_e2,
            ])
            .map_err(|e| e.to_string())?;

        let (_, iou_raw) = dec_out["iou_scores"]
            .try_extract_tensor::<f32>()
            .map_err(|e| e.to_string())?;
        let mut best_idx = 0usize;
        let mut best_iou = f32::NEG_INFINITY;
        for (idx, &score) in iou_raw.iter().take(3).enumerate() {
            if score > best_iou {
                best_iou = score;
                best_idx = idx;
            }
        }

        let (_, mask_raw) = dec_out["pred_masks"]
            .try_extract_tensor::<f32>()
            .map_err(|e| e.to_string())?;
        let stride = 256 * 256;
        let offset = best_idx * stride;
        let mut out_mask = vec![0u8; stride];
        if mask_raw.len() >= offset + stride {
            for i in 0..stride {
                let v = mask_raw[offset + i];
                let prob = 1.0 / (1.0 + (-v).exp());
                out_mask[i] = (prob * 255.0).round().clamp(0.0, 255.0) as u8;
            }
        }

        drop(dec_out);
        guard.last_used = Instant::now();
        Ok(out_mask)
    }
}
