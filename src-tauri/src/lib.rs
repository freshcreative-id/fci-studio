mod ai;
mod imaging;
mod system;

use ai::cutout::CutoutEngine;
use ai::openai::{send_openai_image_request, OpenAiImagePayload, OpenAiImageResult};
use ai::upscale::UpscaleEngine;
use std::path::PathBuf;
use std::sync::Arc;
use system::{SystemMonitorState, SystemStats};
use tauri::{ipc::Response, Manager, State};

struct AppState {
    monitor: SystemMonitorState,
    cutout: Arc<CutoutEngine>,
    upscale: Arc<UpscaleEngine>,
}

#[tauri::command]
async fn get_system_stats(state: State<'_, AppState>) -> Result<SystemStats, String> {
    Ok(state.monitor.snapshot().await)
}

#[tauri::command]
async fn decontaminate_rgba(
    width: usize,
    height: usize,
    rgba: Vec<u8>,
) -> Result<Response, String> {
    let mut buf = rgba;
    let out = tokio::task::spawn_blocking(move || {
        imaging::decontaminate::decontaminate_edges_rgba(&mut buf, width, height);
        buf
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(Response::new(out))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn harmonize_rgba(
    width: usize,
    height: usize,
    rgba: Vec<u8>,
    mean_l: f64,
    scale_l: f64,
    delta_l: f64,
    delta_a: f64,
    delta_b: f64,
    alpha_blend: f64,
    wrap_rgba: Option<Vec<u8>>,
    wrap_w: usize,
    wrap_h: usize,
) -> Result<Response, String> {
    let mut buf = rgba;
    let out = tokio::task::spawn_blocking(move || {
        let wrap = wrap_rgba
            .as_deref()
            .filter(|_| wrap_w > 0 && wrap_h > 0)
            .map(|b| (b, wrap_w, wrap_h));
        imaging::harmonize::apply_lab_harmonize_rgba(
            &mut buf,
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
        buf
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(Response::new(out))
}

#[tauri::command]
async fn run_cutout(state: State<'_, AppState>, rgb: Vec<u8>) -> Result<Response, String> {
    let mask = state.cutout.infer_mask(&rgb).await?;
    Ok(Response::new(mask))
}

#[tauri::command]
async fn run_upscale(
    state: State<'_, AppState>,
    image: Vec<u8>,
    scale: u8,
    tile: u16,
) -> Result<Response, String> {
    let out = state.upscale.run_upscale(&image, scale, tile).await?;
    Ok(Response::new(out))
}

#[tauri::command]
async fn proxy_openai_images(payload: OpenAiImagePayload) -> Result<OpenAiImageResult, String> {
    send_openai_image_request(payload).await
}

fn resolve_resource_paths(app: &tauri::App) -> (Option<PathBuf>, Option<PathBuf>) {
    let res_dir = app.path().resource_dir().ok();
    let dev_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().map(PathBuf::from);

    let model_path = res_dir
        .as_ref()
        .map(|d| d.join("models").join("birefnet-hr-matting-fp16.onnx"))
        .filter(|p| p.exists())
        .or_else(|| {
            dev_root
                .as_ref()
                .map(|d| d.join("tools").join("birefnet").join("birefnet-hr-matting-fp16.onnx"))
                .filter(|p| p.exists())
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

    (model_path, upscayl_dir)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let monitor = SystemMonitorState::new();
    let cutout = Arc::new(CutoutEngine::new(16.0, 8, None));
    let upscale = Arc::new(UpscaleEngine::new(None));

    let cutout_bg = Arc::clone(&cutout);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(AppState {
            monitor,
            cutout,
            upscale,
        })
        .setup(move |app| {
            let (model_path, upscayl_dir) = resolve_resource_paths(app);
            let state = app.state::<AppState>();
            if let Some(mp) = model_path {
                state.cutout.set_model_path(mp);
            }
            if let Some(ud) = upscayl_dir {
                let up = Arc::clone(&state.upscale);
                tauri::async_runtime::spawn(async move {
                    up.set_base_dir(ud).await;
                });
            }

            let idle_cutout = Arc::clone(&cutout_bg);
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(std::time::Duration::from_secs(2));
                loop {
                    interval.tick().await;
                    idle_cutout.maybe_unload_idle().await;
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_system_stats,
            decontaminate_rgba,
            harmonize_rgba,
            run_cutout,
            run_upscale,
            proxy_openai_images,
        ])
        .run(tauri::generate_context!())
        .expect("error while running FCI Studio");
}
