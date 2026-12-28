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

        let exe_path = base_dir
            .join("upscayl-bin-20251207-174704-windows")
            .join("upscayl-bin.exe");
        let models_dir = base_dir.join("models");

        if !exe_path.exists() {
            return Err(format!("Local upscaler binary not found at {}", exe_path.display()));
        }

        let temp_dir = std::env::temp_dir().join(format!("fci-upscayl-{}", uuid::Uuid::new_v4()));
        tokio::fs::create_dir_all(&temp_dir)
            .await
            .map_err(|e| e.to_string())?;

        let input_path = temp_dir.join("input.png");
        let output_path = temp_dir.join("output.jpg");
        tokio::fs::write(&input_path, image_bytes)
            .await
            .map_err(|e| e.to_string())?;

        let scale_str = if scale == 4 { "4" } else { "2" };
        let tile_str = tile.clamp(32, 512).to_string();

        let mut cmd = Command::new(&exe_path);
        cmd.args([
            "-i",
            &input_path.to_string_lossy(),
            "-o",
            &output_path.to_string_lossy(),
            "-m",
            &models_dir.to_string_lossy(),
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
