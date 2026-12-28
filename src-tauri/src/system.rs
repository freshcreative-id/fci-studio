use serde::Serialize;
use sysinfo::{Pid, System};
use tokio::sync::Mutex;

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SystemStats {
    pub total_gb: f64,
    pub used_gb: f64,
    pub ram_pct: u32,
    pub cpu_pct: u32,
    pub app_rss_mb: u64,
    pub cpu_cores: usize,
    pub tier: String,
}

pub struct SystemMonitorState {
    sys: Mutex<System>,
}

impl SystemMonitorState {
    pub fn new() -> Self {
        let mut sys = System::new();
        sys.refresh_memory();
        sys.refresh_cpu_usage();
        Self {
            sys: Mutex::new(sys),
        }
    }

    pub fn hardware_info(&self) -> (f64, usize) {
        let sys = self.sys.blocking_lock();
        let total_gb = sys.total_memory() as f64 / (1024.0 * 1024.0 * 1024.0);
        let cpu_cores = sys.cpus().len().max(1);
        (total_gb, cpu_cores)
    }

    pub async fn snapshot(&self) -> SystemStats {
        let mut sys = self.sys.lock().await;
        sys.refresh_memory();
        sys.refresh_cpu_usage();
        let pid = Pid::from_u32(std::process::id());
        sys.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[pid]), true);

        let total_bytes = sys.total_memory();
        let used_bytes = sys.used_memory();
        let total_gb = total_bytes as f64 / (1024.0 * 1024.0 * 1024.0);
        let used_gb = used_bytes as f64 / (1024.0 * 1024.0 * 1024.0);
        let ram_pct = if total_bytes > 0 {
            ((used_bytes as f64 / total_bytes as f64) * 100.0).round() as u32
        } else {
            0
        };

        let cpu_pct = sys.global_cpu_usage().round().clamp(0.0, 100.0) as u32;
        let app_rss_mb = sys
            .process(pid)
            .map(|p| p.memory() / (1024 * 1024))
            .unwrap_or(0);
        let cpu_cores = sys.cpus().len().max(1);
        let tier = if total_gb <= 5.5 {
            "4GB Eco"
        } else if total_gb <= 10.5 {
            "8GB Balanced"
        } else {
            "16GB+ Pro"
        }
        .to_string();

        SystemStats {
            total_gb: (total_gb * 10.0).round() / 10.0,
            used_gb: (used_gb * 10.0).round() / 10.0,
            ram_pct,
            cpu_pct,
            app_rss_mb,
            cpu_cores,
            tier,
        }
    }
}
