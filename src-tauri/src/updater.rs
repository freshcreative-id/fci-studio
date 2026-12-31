use serde::Serialize;
use std::path::PathBuf;
use tokio::io::AsyncWriteExt;
use tokio::sync::Mutex;

const GITHUB_LATEST_URL: &str = "https://api.github.com/repos/freshcreative-id/fci-studio/releases/latest";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterState {
    pub status: String,
    pub version: Option<String>,
    pub percent: f64,
    pub message: Option<String>,
    pub release_notes: Option<String>,
}

pub struct UpdaterManager {
    state: Mutex<UpdaterState>,
    download_url: Mutex<Option<String>>,
    downloaded_path: Mutex<Option<PathBuf>>,
}

fn parse_semver(v: &str) -> (u64, u64, u64) {
    let clean = v.trim().trim_start_matches('v');
    let mut parts = clean.split('.').map(|s| s.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

impl UpdaterManager {
    pub fn new() -> Self {
        Self {
            state: Mutex::new(UpdaterState {
                status: "idle".to_string(),
                version: None,
                percent: 0.0,
                message: None,
                release_notes: None,
            }),
            download_url: Mutex::new(None),
            downloaded_path: Mutex::new(None),
        }
    }

    pub async fn get_state(&self) -> UpdaterState {
        self.state.lock().await.clone()
    }

    pub async fn check(&self, current_version: &str) -> UpdaterState {
        {
            let mut st = self.state.lock().await;
            st.status = "checking".to_string();
            st.message = None;
            st.release_notes = None;
        }

        let client = reqwest::Client::new();
        let res = client
            .get(GITHUB_LATEST_URL)
            .header("User-Agent", "FCI-Studio-Updater")
            .send()
            .await;

        let json: serde_json::Value = match res {
            Ok(resp) if resp.status().is_success() => match resp.json().await {
                Ok(v) => v,
                Err(e) => {
                    let mut st = self.state.lock().await;
                    st.status = "error".to_string();
                    st.message = Some(e.to_string());
                    return st.clone();
                }
            },
            Ok(resp) => {
                let mut st = self.state.lock().await;
                st.status = "error".to_string();
                st.message = Some(format!("HTTP {}", resp.status()));
                return st.clone();
            }
            Err(e) => {
                let mut st = self.state.lock().await;
                st.status = "error".to_string();
                st.message = Some(e.to_string());
                return st.clone();
            }
        };

        let tag = json.get("tag_name").and_then(|v| v.as_str()).unwrap_or("");
        let latest_ver = tag.trim_start_matches('v').to_string();
        let release_notes = json
            .get("body")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        if parse_semver(&latest_ver) <= parse_semver(current_version) {
            let mut st = self.state.lock().await;
            st.status = "up-to-date".to_string();
            st.version = Some(current_version.to_string());
            st.release_notes = None;
            st.percent = 0.0;
            return st.clone();
        }

        let asset_url = json
            .get("assets")
            .and_then(|a| a.as_array())
            .and_then(|arr| {
                arr.iter().find_map(|item| {
                    let name = item.get("name").and_then(|n| n.as_str())?;
                    if name.ends_with(".exe") && !name.contains("uninstaller") {
                        item.get("browser_download_url").and_then(|u| u.as_str()).map(String::from)
                    } else {
                        None
                    }
                })
            });

        if let Some(url) = asset_url {
            *self.download_url.lock().await = Some(url);
            *self.downloaded_path.lock().await = None;
            let mut st = self.state.lock().await;
            st.status = "available".to_string();
            st.version = Some(latest_ver);
            st.percent = 0.0;
            st.release_notes = release_notes;
            st.clone()
        } else {
            let mut st = self.state.lock().await;
            st.status = "error".to_string();
            st.message = Some("No Windows installer asset found in release.".to_string());
            st.clone()
        }
    }

    pub async fn download(&self) -> UpdaterState {
        let url = match self.download_url.lock().await.clone() {
            Some(u) => u,
            None => {
                let mut st = self.state.lock().await;
                st.status = "error".to_string();
                st.message = Some("No update URL available.".to_string());
                return st.clone();
            }
        };

        {
            let mut st = self.state.lock().await;
            st.status = "downloading".to_string();
            st.percent = 0.0;
        }

        let client = reqwest::Client::new();
        let mut resp = match client
            .get(&url)
            .header("User-Agent", "FCI-Studio-Updater")
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                let mut st = self.state.lock().await;
                st.status = "error".to_string();
                st.message = Some(format!("Download failed (HTTP {})", r.status()));
                return st.clone();
            }
            Err(e) => {
                let mut st = self.state.lock().await;
                st.status = "error".to_string();
                st.message = Some(e.to_string());
                return st.clone();
            }
        };

        let total_len = resp.content_length().unwrap_or(0);
        let file_name = url.rsplit('/').next().unwrap_or("FCI-Studio-Setup.exe");
        let dest = std::env::temp_dir().join(file_name);

        let mut file = match tokio::fs::File::create(&dest).await {
            Ok(f) => f,
            Err(e) => {
                let mut st = self.state.lock().await;
                st.status = "error".to_string();
                st.message = Some(e.to_string());
                return st.clone();
            }
        };

        let mut downloaded: u64 = 0;
        loop {
            match resp.chunk().await {
                Ok(Some(chunk)) => {
                    if let Err(e) = file.write_all(&chunk).await {
                        let _ = tokio::fs::remove_file(&dest).await;
                        let mut st = self.state.lock().await;
                        st.status = "error".to_string();
                        st.message = Some(e.to_string());
                        return st.clone();
                    }
                    downloaded += chunk.len() as u64;
                    if total_len > 0 {
                        let pct = (downloaded as f64 / total_len as f64) * 100.0;
                        self.state.lock().await.percent = pct.clamp(0.0, 100.0);
                    }
                }
                Ok(None) => break,
                Err(e) => {
                    let _ = tokio::fs::remove_file(&dest).await;
                    let mut st = self.state.lock().await;
                    st.status = "error".to_string();
                    st.message = Some(format!("Download interrupted: {}", e));
                    return st.clone();
                }
            }
        }
        if total_len > 0 && downloaded < total_len {
            let _ = tokio::fs::remove_file(&dest).await;
            let mut st = self.state.lock().await;
            st.status = "error".to_string();
            st.message = Some("Incomplete installer download.".to_string());
            return st.clone();
        }
        if let Err(e) = file.flush().await {
            let _ = tokio::fs::remove_file(&dest).await;
            let mut st = self.state.lock().await;
            st.status = "error".to_string();
            st.message = Some(e.to_string());
            return st.clone();
        }

        *self.downloaded_path.lock().await = Some(dest);
        let mut st = self.state.lock().await;
        st.status = "downloaded".to_string();
        st.percent = 100.0;
        st.clone()
    }

    pub async fn install(&self) -> Result<(), String> {
        let path = self
            .downloaded_path
            .lock()
            .await
            .clone()
            .ok_or_else(|| "Installer file not downloaded yet.".to_string())?;
        if !path.exists() {
            return Err("Downloaded installer missing.".to_string());
        }
        std::process::Command::new(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}
