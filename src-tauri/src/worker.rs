use std::collections::HashMap;
use std::net::UdpSocket;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{watch, Mutex, RwLock};

use crate::ai::cutout::CutoutEngine;
use crate::ai::sam2::Sam2Engine;
use crate::ai::upscale::UpscaleEngine;

pub const WORKER_PROTOCOL_VERSION: u32 = 1;
pub const DEFAULT_WORKER_PORT: u16 = 8787;
const MAX_HTTP_BODY_BYTES: usize = 64 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkerConfig {
    pub enabled: bool,
    pub paused: bool,
    pub port: u16,
    pub pin: String,
}

impl Default for WorkerConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            paused: false,
            port: DEFAULT_WORKER_PORT,
            pin: "1234".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkerStatus {
    pub enabled: bool,
    pub running: bool,
    pub paused: bool,
    pub port: u16,
    pub pin: String,
    pub lan_ip: String,
    pub lan_url: String,
    pub protocol: u32,
    pub active_jobs: u32,
    pub completed_jobs: u64,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteHealthInfo {
    pub ok: bool,
    pub paused: bool,
    pub protocol: u32,
    pub active_jobs: u32,
    pub completed_jobs: u64,
    pub host_name: String,
}

pub struct WorkerManager {
    config: Arc<RwLock<WorkerConfig>>,
    running: Arc<AtomicBool>,
    active_jobs: Arc<AtomicU32>,
    completed_jobs: Arc<AtomicU64>,
    last_error: Arc<RwLock<Option<String>>>,
    shutdown_tx: Mutex<Option<watch::Sender<bool>>>,
    job_lock: Arc<Mutex<()>>,
    cutout: Arc<CutoutEngine>,
    sam2: Arc<Sam2Engine>,
    upscale: Arc<UpscaleEngine>,
}

impl WorkerManager {
    pub fn new(
        cutout: Arc<CutoutEngine>,
        sam2: Arc<Sam2Engine>,
        upscale: Arc<UpscaleEngine>,
    ) -> Self {
        Self {
            config: Arc::new(RwLock::new(WorkerConfig::default())),
            running: Arc::new(AtomicBool::new(false)),
            active_jobs: Arc::new(AtomicU32::new(0)),
            completed_jobs: Arc::new(AtomicU64::new(0)),
            last_error: Arc::new(RwLock::new(None)),
            shutdown_tx: Mutex::new(None),
            job_lock: Arc::new(Mutex::new(())),
            cutout,
            sam2,
            upscale,
        }
    }

    pub async fn acquire_job(&self) -> tokio::sync::MutexGuard<'_, ()> {
        self.job_lock.lock().await
    }

    pub async fn get_status(&self) -> WorkerStatus {
        let cfg = self.config.read().await.clone();
        let lan_ip = detect_lan_ipv4();
        let lan_url = format!("http://{}:{}", lan_ip, cfg.port);
        let last_error = self.last_error.read().await.clone();
        WorkerStatus {
            enabled: cfg.enabled,
            running: self.running.load(Ordering::Relaxed),
            paused: cfg.paused,
            port: cfg.port,
            pin: cfg.pin,
            lan_ip,
            lan_url,
            protocol: WORKER_PROTOCOL_VERSION,
            active_jobs: self.active_jobs.load(Ordering::Relaxed),
            completed_jobs: self.completed_jobs.load(Ordering::Relaxed),
            last_error,
        }
    }

    pub async fn set_config(&self, next: WorkerConfig) -> Result<WorkerStatus, String> {
        let port = if next.port == 0 {
            DEFAULT_WORKER_PORT
        } else {
            next.port
        };
        let pin = next.pin.trim().to_string();
        if next.enabled && pin.len() < 4 {
            return Err("PIN minimal 4 karakter.".to_string());
        }

        let prev = self.config.read().await.clone();
        let need_restart = prev.enabled != next.enabled || prev.port != port;

        {
            let mut guard = self.config.write().await;
            *guard = WorkerConfig {
                enabled: next.enabled,
                paused: next.paused,
                port,
                pin,
            };
        }

        if need_restart || !next.enabled {
            self.stop_server().await;
        }

        if next.enabled && (need_restart || !self.running.load(Ordering::Relaxed)) {
            self.start_server(port).await?;
        }

        Ok(self.get_status().await)
    }

    async fn stop_server(&self) {
        let tx = self.shutdown_tx.lock().await.take();
        if let Some(tx) = tx {
            let _ = tx.send(true);
        }
        self.running.store(false, Ordering::Relaxed);
    }

    async fn start_server(&self, port: u16) -> Result<(), String> {
        let addr = format!("0.0.0.0:{}", port);
        let listener = TcpListener::bind(&addr).await.map_err(|e| {
            let msg = format!("Gagal membuka port {}: {}", port, e);
            msg
        })?;

        *self.last_error.write().await = None;
        let (tx, mut rx) = watch::channel(false);
        *self.shutdown_tx.lock().await = Some(tx);
        self.running.store(true, Ordering::Relaxed);

        let config = self.config.clone();
        let running = self.running.clone();
        let active_jobs = self.active_jobs.clone();
        let completed_jobs = self.completed_jobs.clone();
        let last_error = self.last_error.clone();
        let job_lock = self.job_lock.clone();
        let cutout = self.cutout.clone();
        let sam2 = self.sam2.clone();
        let upscale = self.upscale.clone();

        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = rx.changed() => {
                        if *rx.borrow() {
                            break;
                        }
                    }
                    accept_res = listener.accept() => {
                        match accept_res {
                            Ok((stream, _)) => {
                                let config = config.clone();
                                let active_jobs = active_jobs.clone();
                                let completed_jobs = completed_jobs.clone();
                                let job_lock = job_lock.clone();
                                let cutout = cutout.clone();
                                let sam2 = sam2.clone();
                                let upscale = upscale.clone();
                                tokio::spawn(async move {
                                    handle_connection(
                                        stream,
                                        config,
                                        active_jobs,
                                        completed_jobs,
                                        job_lock,
                                        cutout,
                                        sam2,
                                        upscale,
                                    ).await;
                                });
                            }
                            Err(e) => {
                                *last_error.write().await = Some(format!("Accept error: {}", e));
                                tokio::time::sleep(Duration::from_millis(50)).await;
                            }
                        }
                    }
                }
            }
            running.store(false, Ordering::Relaxed);
        });

        Ok(())
    }
}

fn detect_lan_ipv4() -> String {
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = sock.local_addr() {
                let ip = addr.ip();
                if !ip.is_loopback() {
                    return ip.to_string();
                }
            }
        }
    }
    "127.0.0.1".to_string()
}

struct ParsedRequest {
    method: String,
    path: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

async fn read_http_request(stream: &mut TcpStream) -> Result<ParsedRequest, String> {
    let mut buf = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let header_end;

    loop {
        let n = stream
            .read(&mut chunk)
            .await
            .map_err(|e| format!("Read error: {}", e))?;
        if n == 0 {
            return Err("Connection closed before headers".to_string());
        }
        buf.extend_from_slice(&chunk[..n]);
        if let Some(pos) = find_header_end(&buf) {
            header_end = pos;
            break;
        }
        if buf.len() > 64 * 1024 {
            return Err("HTTP headers too large".to_string());
        }
    }

    let header_str = std::str::from_utf8(&buf[..header_end])
        .map_err(|_| "Invalid UTF-8 in HTTP headers".to_string())?;
    let mut lines = header_str.split("\r\n");
    let request_line = lines.next().ok_or("Missing request line")?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_uppercase();
    let raw_path = parts.next().unwrap_or("/");
    let path = raw_path.split('?').next().unwrap_or("/").to_string();

    let mut headers = HashMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }

    let content_length: usize = headers
        .get("content-length")
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);

    if content_length > MAX_HTTP_BODY_BYTES {
        return Err("Payload too large".to_string());
    }

    let body_start = header_end + 4;
    let mut body = Vec::with_capacity(content_length);
    if buf.len() > body_start {
        let already = &buf[body_start..];
        let take = already.len().min(content_length);
        body.extend_from_slice(&already[..take]);
    }

    while body.len() < content_length {
        let remaining = content_length - body.len();
        let to_read = remaining.min(64 * 1024);
        let mut tmp = vec![0u8; to_read];
        let n = stream
            .read(&mut tmp)
            .await
            .map_err(|e| format!("Body read error: {}", e))?;
        if n == 0 {
            return Err("Unexpected EOF reading body".to_string());
        }
        body.extend_from_slice(&tmp[..n]);
    }

    Ok(ParsedRequest {
        method,
        path,
        headers,
        body,
    })
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n")
}

async fn write_http_response(
    stream: &mut TcpStream,
    status: u16,
    reason: &str,
    content_type: &str,
    body: &[u8],
) {
    let head = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        status,
        reason,
        content_type,
        body.len()
    );
    let _ = stream.write_all(head.as_bytes()).await;
    if !body.is_empty() {
        let _ = stream.write_all(body).await;
    }
    let _ = stream.flush().await;
}

#[allow(clippy::too_many_arguments)]
async fn handle_connection(
    mut stream: TcpStream,
    config: Arc<RwLock<WorkerConfig>>,
    active_jobs: Arc<AtomicU32>,
    completed_jobs: Arc<AtomicU64>,
    job_lock: Arc<Mutex<()>>,
    cutout: Arc<CutoutEngine>,
    sam2: Arc<Sam2Engine>,
    upscale: Arc<UpscaleEngine>,
) {
    let req = match read_http_request(&mut stream).await {
        Ok(r) => r,
        Err(e) => {
            write_http_response(&mut stream, 400, "Bad Request", "text/plain", e.as_bytes()).await;
            return;
        }
    };

    let cfg = config.read().await.clone();
    if !cfg.enabled {
        write_http_response(
            &mut stream,
            503,
            "Service Unavailable",
            "text/plain",
            b"LAN Worker is disabled on host",
        )
        .await;
        return;
    }

    let provided_pin = req
        .headers
        .get("x-worker-pin")
        .map(|s| s.as_str())
        .unwrap_or("");
    if provided_pin != cfg.pin {
        write_http_response(
            &mut stream,
            401,
            "Unauthorized",
            "text/plain",
            b"Invalid Worker PIN",
        )
        .await;
        return;
    }

    if req.method == "GET" && req.path == "/health" {
        let host_name = std::env::var("COMPUTERNAME")
            .or_else(|_| std::env::var("HOSTNAME"))
            .unwrap_or_else(|_| "PC-Host".to_string());
        let info = RemoteHealthInfo {
            ok: true,
            paused: cfg.paused,
            protocol: WORKER_PROTOCOL_VERSION,
            active_jobs: active_jobs.load(Ordering::Relaxed),
            completed_jobs: completed_jobs.load(Ordering::Relaxed),
            host_name,
        };
        let json = serde_json::to_vec(&info).unwrap_or_default();
        write_http_response(&mut stream, 200, "OK", "application/json", &json).await;
        return;
    }

    if cfg.paused {
        write_http_response(
            &mut stream,
            503,
            "Service Unavailable",
            "text/plain",
            b"LAN Worker is paused by host",
        )
        .await;
        return;
    }

    if req.method != "POST" {
        write_http_response(
            &mut stream,
            405,
            "Method Not Allowed",
            "text/plain",
            b"Method not allowed",
        )
        .await;
        return;
    }

    // Serialize heavy AI jobs on the host using a single-job queue mutex
    let _guard = job_lock.lock().await;
    active_jobs.fetch_add(1, Ordering::Relaxed);

    let result: Result<Vec<u8>, String> = match req.path.as_str() {
        "/cutout" => cutout.infer_mask(&req.body).await,
        "/sam2" => {
            let image_key = req
                .headers
                .get("x-image-key")
                .cloned()
                .ok_or_else(|| "Missing x-image-key".to_string());
            match image_key {
                Ok(key) => {
                    let parse_opt = |k: &str| -> Option<f32> {
                        req.headers.get(k).and_then(|s| s.parse::<f32>().ok())
                    };
                    let bbox = match (
                        parse_opt("x-min-x"),
                        parse_opt("x-min-y"),
                        parse_opt("x-max-x"),
                        parse_opt("x-max-y"),
                    ) {
                        (Some(x1), Some(y1), Some(x2), Some(y2)) => Some((x1, y1, x2, y2)),
                        _ => None,
                    };
                    let point = match (parse_opt("x-point-x"), parse_opt("x-point-y")) {
                        (Some(px), Some(py)) => Some((px, py)),
                        _ => None,
                    };
                    sam2.predict_prompt(&key, &req.body, point, bbox).await
                }
                Err(e) => Err(e),
            }
        }
        "/upscale" => {
            let scale: Result<u8, String> = req
                .headers
                .get("x-scale")
                .ok_or_else(|| "Missing x-scale".to_string())
                .and_then(|s| s.parse().map_err(|_| "Invalid x-scale".to_string()));
            let tile: Result<u16, String> = req
                .headers
                .get("x-tile")
                .ok_or_else(|| "Missing x-tile".to_string())
                .and_then(|s| s.parse().map_err(|_| "Invalid x-tile".to_string()));
            match (scale, tile) {
                (Ok(s), Ok(t)) => upscale.run_upscale(&req.body, s, t).await,
                (Err(e), _) | (_, Err(e)) => Err(e),
            }
        }
        _ => Err(format!("Unknown worker route: {}", req.path)),
    };

    active_jobs.fetch_sub(1, Ordering::Relaxed);

    match result {
        Ok(bytes) => {
            completed_jobs.fetch_add(1, Ordering::Relaxed);
            write_http_response(
                &mut stream,
                200,
                "OK",
                "application/octet-stream",
                &bytes,
            )
            .await;
        }
        Err(err) => {
            let status = if err.starts_with("Unknown worker route") {
                404
            } else {
                500
            };
            write_http_response(&mut stream, status, "Error", "text/plain", err.as_bytes()).await;
        }
    }
}

fn normalize_worker_base_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Host URL kosong.".to_string());
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        Ok(trimmed.to_string())
    } else {
        Ok(format!("http://{}", trimmed))
    }
}

pub async fn test_remote_worker(url: String, pin: String) -> Result<RemoteHealthInfo, String> {
    let base = normalize_worker_base_url(&url)?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let resp = client
        .get(format!("{}/health", base))
        .header("x-worker-pin", pin.trim())
        .send()
        .await
        .map_err(|e| format!("Gagal konek ke {}: {}", base, e))?;

    let status = resp.status();
    if status.as_u16() == 401 {
        return Err("PIN salah (401 Unauthorized).".to_string());
    }
    if !status.is_success() {
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("Host error ({}): {}", status.as_u16(), text));
    }

    let info: RemoteHealthInfo = resp
        .json()
        .await
        .map_err(|e| format!("Respon host tidak valid: {}", e))?;

    if info.protocol != WORKER_PROTOCOL_VERSION {
        return Err(format!(
            "Versi protokol tidak cocok (host v{}, app v{}). Update FCI Studio di kedua PC.",
            info.protocol, WORKER_PROTOCOL_VERSION
        ));
    }

    Ok(info)
}

pub async fn remote_worker_call(
    url: String,
    pin: String,
    route: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
) -> Result<Vec<u8>, String> {
    let base = normalize_worker_base_url(&url)?;
    let clean_route = route.trim_start_matches('/');
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let mut req = client
        .post(format!("{}/{}", base, clean_route))
        .header("x-worker-pin", pin.trim());

    for (k, v) in headers {
        req = req.header(k, v);
    }

    let resp = req
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Gagal kirim job ke {}: {}", base, e))?;

    let status = resp.status();
    if !status.is_success() {
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("Remote worker ({}): {}", status.as_u16(), text));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Gagal baca hasil dari host: {}", e))?;
    Ok(bytes.to_vec())
}
