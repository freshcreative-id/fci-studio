use ort::environment::Environment;
use ort::ep::{CPU, DirectML};
use ort::session::{builder::GraphOptimizationLevel, Session};
use ort::value::Tensor;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

const MODEL_SIZE: usize = 1024;
const MEAN: [f32; 3] = [0.485, 0.456, 0.406];
const STD: [f32; 3] = [0.229, 0.224, 0.225];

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
    ORT_ENV.get().ok_or_else(|| "Failed to init ORT environment".to_string())
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ProviderKind {
    DirectMl,
    Cpu,
}

pub struct CutoutEngine {
    inner: Mutex<CutoutInner>,
}

struct CutoutInner {
    session: Option<(Session, ProviderKind)>,
    prefer_cpu: bool,
    last_used: Instant,
    idle_unload: Duration,
    cpu_threads: usize,
    model_path: Option<PathBuf>,
}

impl CutoutEngine {
    pub fn new(total_ram_gb: f64, cpu_cores: usize, model_path: Option<PathBuf>) -> Self {
        let is_very_low_ram = total_ram_gb <= 5.5;
        let is_low_ram = total_ram_gb <= 10.5;
        let idle_unload = if is_very_low_ram {
            Duration::from_secs(2)
        } else {
            Duration::from_secs(10)
        };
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
                session: None,
                // DirectML on 2048x2048 BiRefNet spikes ~14-15 GB in process working set;
                // CPU with arena disabled keeps peak RAM low and stable across 16GB+ PCs.
                prefer_cpu: true,
                last_used: Instant::now(),
                idle_unload,
                cpu_threads,
                model_path,
            }),
        }
    }

    pub fn set_model_path(&self, path: PathBuf) {
        if let Ok(mut guard) = self.inner.try_lock() {
            guard.model_path = Some(path);
        }
    }

    pub async fn maybe_unload_idle(&self) {
        let mut guard = self.inner.lock().await;
        if guard.session.is_some() && guard.last_used.elapsed() >= guard.idle_unload {
            guard.session = None;
        }
    }

    fn build_session(model_path: &Path, force_cpu: bool, cpu_threads: usize) -> Result<(Session, ProviderKind), String> {
        let env = ort_env()?;
        if !force_cpu {
            if let Ok(builder) = Session::builder(env) {
                if let Ok(builder) = builder.with_optimization_level(GraphOptimizationLevel::Level1) {
                    if let Ok(builder) = builder.with_parallel_execution(false) {
                        if let Ok(builder) = builder.with_memory_pattern(false) {
                            if let Ok(mut builder) = builder.with_execution_providers([DirectML::default().build()]) {
                                if let Ok(sess) = builder.commit_from_file(model_path) {
                                    return Ok((sess, ProviderKind::DirectMl));
                                }
                            }
                        }
                    }
                }
            }
        }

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
        let sess = builder.commit_from_file(model_path).map_err(|e| e.to_string())?;
        Ok((sess, ProviderKind::Cpu))
    }

    pub async fn infer_mask(&self, rgb_bytes: &[u8]) -> Result<Vec<u8>, String> {
        let pixel_count = MODEL_SIZE * MODEL_SIZE;
        if rgb_bytes.len() != pixel_count * 3 {
            return Err(format!("Expected {} RGB bytes, got {}", pixel_count * 3, rgb_bytes.len()));
        }

        let mut tensor_data = vec![0.0f32; 3 * pixel_count];
        let inv255 = 1.0f32 / 255.0;
        let inv_std = [1.0 / STD[0], 1.0 / STD[1], 1.0 / STD[2]];
        for i in 0..pixel_count {
            let p = i * 3;
            tensor_data[i] = (rgb_bytes[p] as f32 * inv255 - MEAN[0]) * inv_std[0];
            tensor_data[pixel_count + i] = (rgb_bytes[p + 1] as f32 * inv255 - MEAN[1]) * inv_std[1];
            tensor_data[2 * pixel_count + i] = (rgb_bytes[p + 2] as f32 * inv255 - MEAN[2]) * inv_std[2];
        }

        let mut guard = self.inner.lock().await;
        let model_path = guard
            .model_path
            .clone()
            .ok_or_else(|| "Missing BiRefNet model path".to_string())?;

        if guard.session.is_none() {
            let sess = Self::build_session(&model_path, guard.prefer_cpu, guard.cpu_threads)?;
            guard.session = Some(sess);
        }

        let cpu_threads = guard.cpu_threads;
        let mut force_cpu = guard.prefer_cpu;

        let mut tensor_opt = Some(tensor_data);
        for attempt in 0..2 {
            enum StepOutcome {
                Done(Vec<u8>),
                RetryCpu,
            }

            let outcome = {
                let (sess, kind) = guard
                    .session
                    .as_mut()
                    .ok_or_else(|| "Session unavailable".to_string())?;
                let input_vec = if *kind == ProviderKind::DirectMl && !force_cpu {
                    tensor_opt.as_ref().cloned().unwrap_or_default()
                } else {
                    tensor_opt.take().unwrap_or_default()
                };
                let input_tensor = Tensor::from_array(([1usize, 3, MODEL_SIZE, MODEL_SIZE], input_vec))
                    .map_err(|e| e.to_string())?;
                let run_res = sess.run(ort::inputs![input_tensor]);

                match run_res {
                    Ok(outputs) => {
                        let (_, first) = outputs
                            .iter()
                            .next()
                            .ok_or_else(|| "BiRefNet returned no output".to_string())?;
                        let (_, raw) = first.try_extract_tensor::<f32>().map_err(|e| e.to_string())?;

                        let mut needs_sigmoid = false;
                        let mut non_finite = 0usize;
                        for &v in raw.iter() {
                            if !v.is_finite() {
                                non_finite += 1;
                                continue;
                            }
                            if v < -1e-5 || v > 1.0 + 1e-5 {
                                needs_sigmoid = true;
                            }
                        }

                        let mut out = vec![0u8; pixel_count];
                        let mut fg_count = 0usize;
                        for i in 0..pixel_count.min(raw.len()) {
                            let v = raw[i];
                            if !v.is_finite() {
                                continue;
                            }
                            let prob = if needs_sigmoid { 1.0 / (1.0 + (-v).exp()) } else { v };
                            let alpha = (prob * 255.0).round().clamp(0.0, 255.0) as u8;
                            out[i] = alpha;
                            if alpha >= 40 {
                                fg_count += 1;
                            }
                        }

                        if *kind == ProviderKind::DirectMl
                            && !force_cpu
                            && (non_finite > pixel_count / 20 || fg_count < 16)
                        {
                            StepOutcome::RetryCpu
                        } else {
                            StepOutcome::Done(out)
                        }
                    }
                    Err(e) => {
                        if *kind == ProviderKind::DirectMl && !force_cpu && attempt == 0 {
                            StepOutcome::RetryCpu
                        } else {
                            return Err(e.to_string());
                        }
                    }
                }
            };

            match outcome {
                StepOutcome::Done(out) => {
                    guard.last_used = Instant::now();
                    // Free ORT session/weights immediately so Harmonize/Shadow/Generate never hold model RAM.
                    guard.session = None;
                    return Ok(out);
                }
                StepOutcome::RetryCpu => {
                    guard.prefer_cpu = true;
                    force_cpu = true;
                    guard.session = Some(Self::build_session(&model_path, true, cpu_threads)?);
                }
            }
        }

        Err("Cutout inference failed".to_string())
    }
}
