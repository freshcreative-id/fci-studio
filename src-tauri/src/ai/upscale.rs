use std::path::PathBuf;
use tokio::process::Command;
use tokio::sync::Mutex;

pub struct UpscaleEngine {
    lock: Mutex<()>,
    base_dir: Mutex<Option<PathBuf>>,
}

impl UpscaleEngine {
    pub fn new(base_dir: Option<PathBuf>) -> Self {
        Self {
            lock: Mutex::new(()),
            base_dir: Mutex::new(base_dir),
        }
    }

    pub async fn set_base_dir(&self, dir: PathBuf) {
        *self.base_dir.lock().await = Some(dir);
    }

    pub async fn run_upscale(&self, image_bytes: &[u8], scale: u8, tile: u16) -> Result<Vec<u8>, String> {
        let _guard = self.lock.lock().await;
        let base_dir = self
            .base_dir
            .lock()
            .await
            .clone()
            .ok_or_else(|| "Upscaler directory not configured".to_string())?;

        let flat_exe = base_dir.join("upscayl-bin.exe");
        let nested_exe = base_dir
            .join("upscayl-bin-20251207-174704-windows")
            .join("upscayl-bin.exe");
        let exe_path = if flat_exe.exists() { flat_exe } else { nested_exe };

        let temp_dir = std::env::temp_dir().join(format!("fci-upscayl-{}", uuid::Uuid::new_v4()));
        tokio::fs::create_dir_all(&temp_dir)
            .await
            .map_err(|e| e.to_string())?;

        let nested_models = base_dir.join("models");
        let models_dir = if nested_models.join("remacri-4x.bin").exists() {
            nested_models
        } else {
            // upscayl-bin requires the -m directory basename to literally be "models"
            let temp_models = temp_dir.join("models");
            tokio::fs::create_dir_all(&temp_models)
                .await
                .map_err(|e| e.to_string())?;
            for fname in ["remacri-4x.bin", "remacri-4x.param"] {
                let src = base_dir.join(fname);
                if src.exists() {
                    tokio::fs::copy(&src, temp_models.join(fname))
                        .await
                        .map_err(|e| e.to_string())?;
                }
            }
            temp_models
        };

        if !exe_path.exists() {
            let _ = tokio::fs::remove_dir_all(&temp_dir).await;
            return Err(format!("Local upscaler binary not found at {}", exe_path.display()));
        }

        let input_path = temp_dir.join("input.png");
        let output_path = temp_dir.join("output.jpg");
        tokio::fs::write(&input_path, image_bytes)
            .await
            .map_err(|e| e.to_string())?;

        let scale_str = if scale == 4 { "4" } else { "2" };
        let tile_str = tile.clamp(32, 512).to_string();

        let strip_unc = |p: &std::path::Path| -> String {
            let s = p.to_string_lossy();
            s.strip_prefix(r"\\?\").unwrap_or(&s).to_string()
        };

        let mut cmd = Command::new(&exe_path);
        if let Some(exe_dir) = exe_path.parent() {
            cmd.current_dir(exe_dir);
        }
        cmd.args([
            "-i",
            &strip_unc(&input_path),
            "-o",
            &strip_unc(&output_path),
            "-m",
            &strip_unc(&models_dir),
            "-n",
            "remacri-4x",
            "-s",
            scale_str,
            "-t",
            &tile_str,
            "-f",
            "jpg",
        ]);
        #[cfg(target_os = "windows")]
        {
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            const BELOW_NORMAL_PRIORITY_CLASS: u32 = 0x0000_4000;
            cmd.creation_flags(CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS);
        }

        let output = cmd.output().await.map_err(|e| e.to_string())?;
        let result = if output.status.success() && output_path.exists() {
            tokio::fs::read(&output_path).await.map_err(|e| e.to_string())
        } else {
            let stderr = String::from_utf8_lossy(&output.stderr);
            Err(format!("Upscaler failed ({}): {}", output.status, stderr))
        };

        let _ = tokio::fs::remove_dir_all(&temp_dir).await;
        result
    }
}
