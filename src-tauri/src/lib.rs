mod ai;
mod imaging;
mod system;
mod updater;
mod worker;

use ai::cutout::CutoutEngine;
use ai::openai::{
    describe_style_images_request, send_openai_image_request, OpenAiDescribeStylePayload,
    OpenAiDescribeStyleResult, OpenAiImagePayload, OpenAiImageResult,
};
use ai::sam2::Sam2Engine;
use ai::upscale::UpscaleEngine;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use system::{SystemMonitorState, SystemStats};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, Manager, State,
};
use updater::{UpdaterManager, UpdaterState};
use worker::{RemoteHealthInfo, WorkerConfig, WorkerManager, WorkerStatus};

fn header_str<'a>(req: &'a Request<'_>, key: &str) -> Result<&'a str, String> {
    req.headers()
        .get(key)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| format!("Missing header: {}", key))
}

fn raw_body_bytes(req: &Request<'_>) -> Result<Vec<u8>, String> {
    match req.body() {
        InvokeBody::Raw(bytes) => Ok(bytes.clone()),
        _ => Err("Expected raw binary payload".to_string()),
    }
}

struct AppState {
    monitor: SystemMonitorState,
    cutout: Arc<CutoutEngine>,
    sam2: Arc<Sam2Engine>,
    upscale: Arc<UpscaleEngine>,
    updater: UpdaterManager,
    worker: WorkerManager,
}

#[tauri::command]
async fn updater_get_state(state: State<'_, AppState>) -> Result<UpdaterState, String> {
    Ok(state.updater.get_state().await)
}

#[tauri::command]
async fn updater_check(state: State<'_, AppState>, current_version: String) -> Result<UpdaterState, String> {
    Ok(state.updater.check(&current_version).await)
}

#[tauri::command]
async fn updater_download(state: State<'_, AppState>) -> Result<UpdaterState, String> {
    Ok(state.updater.download().await)
}

#[tauri::command]
async fn updater_install(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.updater.install().await?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
async fn get_system_stats(state: State<'_, AppState>) -> Result<SystemStats, String> {
    Ok(state.monitor.snapshot().await)
}

#[tauri::command]
async fn decontaminate_rgba(request: Request<'_>) -> Result<Response, String> {
    let width: usize = header_str(&request, "x-width")?.parse().map_err(|_| "Invalid x-width".to_string())?;
    let height: usize = header_str(&request, "x-height")?.parse().map_err(|_| "Invalid x-height".to_string())?;
    let mut buf = raw_body_bytes(&request)?;
    let out = tokio::task::spawn_blocking(move || {
        imaging::decontaminate::decontaminate_edges_rgba(&mut buf, width, height);
        buf
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(Response::new(out))
}

#[tauri::command]
async fn harmonize_rgba(request: Request<'_>) -> Result<Response, String> {
    let width: usize = header_str(&request, "x-width")?.parse().map_err(|_| "Invalid x-width".to_string())?;
    let height: usize = header_str(&request, "x-height")?.parse().map_err(|_| "Invalid x-height".to_string())?;
    let mean_l: f64 = header_str(&request, "x-mean-l")?.parse().map_err(|_| "Invalid x-mean-l".to_string())?;
    let scale_l: f64 = header_str(&request, "x-scale-l")?.parse().map_err(|_| "Invalid x-scale-l".to_string())?;
    let delta_l: f64 = header_str(&request, "x-delta-l")?.parse().map_err(|_| "Invalid x-delta-l".to_string())?;
    let delta_a: f64 = header_str(&request, "x-delta-a")?.parse().map_err(|_| "Invalid x-delta-a".to_string())?;
    let delta_b: f64 = header_str(&request, "x-delta-b")?.parse().map_err(|_| "Invalid x-delta-b".to_string())?;
    let alpha_blend: f64 = header_str(&request, "x-alpha-blend")?.parse().map_err(|_| "Invalid x-alpha-blend".to_string())?;
    let wrap_w: usize = header_str(&request, "x-wrap-w").ok().and_then(|s| s.parse().ok()).unwrap_or(0);
    let wrap_h: usize = header_str(&request, "x-wrap-h").ok().and_then(|s| s.parse().ok()).unwrap_or(0);

    let mut combined = raw_body_bytes(&request)?;
    let main_len = width.saturating_mul(height).saturating_mul(4);
    if combined.len() < main_len {
        return Err("RGBA buffer smaller than width*height*4".to_string());
    }
    let wrap_bytes = combined.split_off(main_len);

    let out = tokio::task::spawn_blocking(move || {
        let wrap = if wrap_w > 0 && wrap_h > 0 && wrap_bytes.len() >= wrap_w * wrap_h * 4 {
            Some((wrap_bytes.as_slice(), wrap_w, wrap_h))
        } else {
            None
        };
        imaging::harmonize::apply_lab_harmonize_rgba(
            &mut combined,
            width,
            height,
            mean_l,
            scale_l,
            delta_l,
            delta_a,
            delta_b,
            alpha_blend,
            wrap,
        );
        combined
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(Response::new(out))
}

#[tauri::command]
async fn run_cutout(state: State<'_, AppState>, request: Request<'_>) -> Result<Response, String> {
    let rgb = raw_body_bytes(&request)?;
    let _job = state.worker.acquire_job().await;
    let mask = state.cutout.infer_mask(&rgb).await?;
    Ok(Response::new(mask))
}

#[tauri::command]
async fn run_sam2_box(state: State<'_, AppState>, request: Request<'_>) -> Result<Response, String> {
    let image_key = header_str(&request, "x-image-key")?.to_string();
    let parse_opt = |k: &str| -> Option<f32> {
        header_str(&request, k).ok().and_then(|s| s.parse::<f32>().ok())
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
    let rgb = raw_body_bytes(&request)?;
    let _job = state.worker.acquire_job().await;
    let mask = state
        .sam2
        .predict_prompt(&image_key, &rgb, point, bbox)
        .await?;
    Ok(Response::new(mask))
}

#[tauri::command]
async fn unload_sam2(state: State<'_, AppState>) -> Result<(), String> {
    state.sam2.unload().await;
    Ok(())
}

#[tauri::command]
async fn run_upscale(state: State<'_, AppState>, request: Request<'_>) -> Result<Response, String> {
    let scale: u8 = header_str(&request, "x-scale")?.parse().map_err(|_| "Invalid x-scale".to_string())?;
    let tile: u16 = header_str(&request, "x-tile")?.parse().map_err(|_| "Invalid x-tile".to_string())?;
    let image = raw_body_bytes(&request)?;
    let _job = state.worker.acquire_job().await;
    let out = state.upscale.run_upscale(&image, scale, tile).await?;
    Ok(Response::new(out))
}

#[tauri::command]
async fn worker_get_status(state: State<'_, AppState>) -> Result<WorkerStatus, String> {
    Ok(state.worker.get_status().await)
}

#[tauri::command]
async fn worker_set_config(
    state: State<'_, AppState>,
    config: WorkerConfig,
) -> Result<WorkerStatus, String> {
    state.worker.set_config(config).await
}

#[tauri::command]
async fn worker_test_remote(url: String, pin: String) -> Result<RemoteHealthInfo, String> {
    worker::test_remote_worker(url, pin).await
}

#[tauri::command]
async fn worker_remote_call(request: Request<'_>) -> Result<Response, String> {
    let url = header_str(&request, "x-worker-url")?.to_string();
    let pin = header_str(&request, "x-worker-pin")?.to_string();
    let route = header_str(&request, "x-worker-route")?.to_string();
    let mut forward_headers = HashMap::new();
    for key in [
        "x-image-key",
        "x-min-x",
        "x-min-y",
        "x-max-x",
        "x-max-y",
        "x-point-x",
        "x-point-y",
        "x-scale",
        "x-tile",
    ] {
        if let Ok(val) = header_str(&request, key) {
            forward_headers.insert(key.to_string(), val.to_string());
        }
    }
    let body = raw_body_bytes(&request)?;
    let out = worker::remote_worker_call(url, pin, route, forward_headers, body).await?;
    Ok(Response::new(out))
}

#[tauri::command]
async fn proxy_openai_images(payload: OpenAiImagePayload) -> Result<OpenAiImageResult, String> {
    send_openai_image_request(payload).await
}

#[tauri::command]
async fn proxy_openai_describe_style(
    payload: OpenAiDescribeStylePayload,
) -> Result<OpenAiDescribeStyleResult, String> {
    describe_style_images_request(payload).await
}

#[derive(serde::Serialize, serde::Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ConnectionSettings {
    remember: bool,
    api_key: String,
    endpoint: String,
}

fn connection_settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("connection.json"))
}

#[tauri::command]
async fn load_connection_settings(app: AppHandle) -> Result<ConnectionSettings, String> {
    let path = connection_settings_path(&app)?;
    if let Ok(raw) = tokio::fs::read_to_string(path).await {
        if let Ok(parsed) = serde_json::from_str::<ConnectionSettings>(&raw) {
            return Ok(parsed);
        }
    }
    Ok(ConnectionSettings::default())
}

#[tauri::command]
async fn save_connection_settings(
    app: AppHandle,
    payload: ConnectionSettings,
) -> Result<(), String> {
    let path = connection_settings_path(&app)?;
    let json = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
    tokio::fs::write(path, json).await.map_err(|e| e.to_string())?;
    Ok(())
}

fn resolve_resource_paths(app: &tauri::App) -> (Option<PathBuf>, Option<PathBuf>, Option<PathBuf>) {
    let res_dir = app.path().resource_dir().ok();
    let dev_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().map(PathBuf::from);

    let model_dir = res_dir
        .as_ref()
        .map(|d| d.join("models"))
        .filter(|p| {
            p.join("withoutbg-open-weights-backbone.onnx").exists()
                && p.join("withoutbg-open-weights.onnx").exists()
        })
        .or_else(|| {
            dev_root
                .as_ref()
                .map(|d| d.join("tools").join("withoutbg"))
                .filter(|p| {
                    p.join("withoutbg-open-weights-backbone.onnx").exists()
                        && p.join("withoutbg-open-weights.onnx").exists()
                })
        });

    let sam2_dir = res_dir
        .as_ref()
        .map(|d| d.join("sam2"))
        .filter(|p| p.join("vision_encoder.onnx").exists())
        .or_else(|| {
            dev_root
                .as_ref()
                .map(|d| d.join("tools").join("sam2"))
                .filter(|p| p.join("vision_encoder.onnx").exists())
        });

    let upscayl_dir = res_dir
        .as_ref()
        .map(|d| d.join("upscayl-ncnn"))
        .filter(|p| p.exists())
        .or_else(|| {
            dev_root
                .as_ref()
                .map(|d| d.join("tools").join("upscayl-ncnn"))
                .filter(|p| p.exists())
        });

    (model_dir, sam2_dir, upscayl_dir)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let monitor = SystemMonitorState::new();
    let (total_gb, cpu_cores) = monitor.hardware_info();
    let cutout = Arc::new(CutoutEngine::new(total_gb, cpu_cores, None));
    let sam2 = Arc::new(Sam2Engine::new(total_gb, cpu_cores, None));
    let upscale = Arc::new(UpscaleEngine::new(None));

    let cutout_bg = Arc::clone(&cutout);
    let sam2_bg = Arc::clone(&sam2);
    let worker = WorkerManager::new(
        Arc::clone(&cutout),
        Arc::clone(&sam2),
        Arc::clone(&upscale),
    );

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .manage(AppState {
            monitor,
            cutout,
            sam2,
            upscale,
            updater: UpdaterManager::new(),
            worker,
        })
        .setup(move |app| {
            let (model_dir, sam2_dir, upscayl_dir) = resolve_resource_paths(app);
            let state = app.state::<AppState>();
            if let Some(md) = model_dir {
                state.cutout.set_model_dir(md);
            }
            if let Some(sd) = sam2_dir {
                state.sam2.set_dir(sd);
            }
            if let Some(ud) = upscayl_dir {
                let up = Arc::clone(&state.upscale);
                tauri::async_runtime::spawn(async move {
                    up.set_base_dir(ud).await;
                });
            }

            let idle_cutout = Arc::clone(&cutout_bg);
            let idle_sam2 = Arc::clone(&sam2_bg);
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(std::time::Duration::from_secs(2));
                loop {
                    interval.tick().await;
                    idle_cutout.maybe_unload_idle().await;
                    idle_sam2.maybe_unload_idle().await;
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_system_stats,
            decontaminate_rgba,
            harmonize_rgba,
            run_cutout,
            run_sam2_box,
            unload_sam2,
            run_upscale,
            proxy_openai_images,
            proxy_openai_describe_style,
            load_connection_settings,
            save_connection_settings,
            updater_get_state,
            updater_check,
            updater_download,
            updater_install,
            worker_get_status,
            worker_set_config,
            worker_test_remote,
            worker_remote_call,
        ])
        .run(tauri::generate_context!())
        .expect("error while running FCI Studio");
}
