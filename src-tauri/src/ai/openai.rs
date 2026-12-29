use base64::Engine as _;
use reqwest::multipart::{Form, Part};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenAiImagePayload {
    pub api_key: String,
    pub endpoint: String,
    pub model: String,
    pub prompt: String,
    pub quality: String,
    pub size: String,
    pub background: String,
    pub output_format: String,
    pub image_count: u8,
    pub images: Vec<Vec<u8>>,
    pub mask: Option<Vec<u8>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenAiImageResult {
    pub endpoint: String,
    pub images_b64: Vec<String>,
    pub usage: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenAiDescribeStylePayload {
    pub api_key: String,
    pub endpoint: String,
    pub images: Vec<OpenAiStyleImageInput>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenAiStyleImageInput {
    pub mime: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenAiDescribeStyleResult {
    pub description: String,
    pub cached: bool,
    pub usage: Option<serde_json::Value>,
}

fn read_env_local_var(key: &str) -> Option<String> {
    if let Ok(v) = std::env::var(key) {
        let trimmed = v.trim().to_string();
        if !trimmed.is_empty() {
            return Some(trimmed);
        }
    }
    let candidates = [
        std::env::current_dir().ok(),
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().map(PathBuf::from),
    ];
    for base in candidates.into_iter().flatten() {
        for name in [".env.local", ".env"] {
            let p = base.join(name);
            if let Ok(text) = std::fs::read_to_string(p) {
                for line in text.lines() {
                    let line = line.trim();
                    if line.is_empty() || line.starts_with('#') {
                        continue;
                    }
                    if let Some((k, v)) = line.split_once('=') {
                        if k.trim() == key {
                            let val = v.trim().trim_matches('"').trim_matches('\'').to_string();
                            if !val.is_empty() {
                                return Some(val);
                            }
                        }
                    }
                }
            }
        }
    }
    None
}

fn resolve_base_url(endpoint: &str) -> String {
    let mut base = endpoint.trim().trim_end_matches('/').to_string();
    if base.is_empty() {
        base = read_env_local_var("OPENAI_BASE_URL")
            .or_else(|| read_env_local_var("OPENAI_ENDPOINT"))
            .unwrap_or_else(|| "https://api.openai.com".to_string())
            .trim_end_matches('/')
            .to_string();
    }
    if let Some(stripped) = base.strip_suffix("/v1") {
        base = stripped.to_string();
    }
    base
}

fn resolve_api_key(api_key: &str) -> Result<String, String> {
    if !api_key.trim().is_empty() {
        return Ok(api_key.trim().to_string());
    }
    read_env_local_var("OPENAI_API_KEY")
        .ok_or_else(|| "Missing OpenAI API key (set in Settings or .env.local)".to_string())
}

fn normalize_images_url(endpoint: &str, is_edit: bool) -> String {
    let base = resolve_base_url(endpoint);
    if is_edit {
        format!("{}/v1/images/edits", base)
    } else {
        format!("{}/v1/images/generations", base)
    }
}

pub async fn send_openai_image_request(payload: OpenAiImagePayload) -> Result<OpenAiImageResult, String> {
    let resolved_key = resolve_api_key(&payload.api_key)?;

    let client = reqwest::Client::new();
    let is_edit = !payload.images.is_empty();
    let url = normalize_images_url(&payload.endpoint, is_edit);

    let response = if is_edit {
        let mut form = Form::new()
            .text("model", payload.model)
            .text("prompt", payload.prompt)
            .text("n", payload.image_count.to_string())
            .text("size", payload.size)
            .text("quality", payload.quality);

        if !payload.background.is_empty() && payload.background != "auto" {
            form = form.text("background", payload.background);
        }

        for (idx, bytes) in payload.images.into_iter().enumerate() {
            let part = Part::bytes(bytes)
                .file_name(format!("image-{}.png", idx))
                .mime_str("image/png")
                .map_err(|e| e.to_string())?;
            form = form.part("image[]", part);
        }

        if let Some(mask_bytes) = payload.mask {
            let mask_part = Part::bytes(mask_bytes)
                .file_name("mask.png")
                .mime_str("image/png")
                .map_err(|e| e.to_string())?;
            form = form.part("mask", mask_part);
        }

        client
            .post(&url)
            .bearer_auth(&resolved_key)
            .multipart(form)
            .send()
            .await
            .map_err(|e| e.to_string())?
    } else {
        let body = serde_json::json!({
            "model": payload.model,
            "prompt": payload.prompt,
            "n": payload.image_count,
            "size": payload.size,
            "quality": payload.quality,
            "output_format": payload.output_format,
        });
        client
            .post(&url)
            .bearer_auth(&resolved_key)
            .json(&body)
            .send()
            .await
            .map_err(|e| e.to_string())?
    };

    let status = response.status();
    let json_val: serde_json::Value = response.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        let msg = json_val
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
            .unwrap_or("OpenAI API request failed");
        return Err(format!("HTTP {}: {}", status, msg));
    }

    let mut out_images = Vec::new();
    if let Some(arr) = json_val.get("data").and_then(|d| d.as_array()) {
        for item in arr {
            if let Some(b64) = item.get("b64_json").and_then(|v| v.as_str()) {
                out_images.push(b64.to_string());
            }
        }
    }

    Ok(OpenAiImageResult {
        endpoint: url,
        images_b64: out_images,
        usage: json_val.get("usage").cloned(),
    })
}

fn compute_style_cache_key(images: &[OpenAiStyleImageInput]) -> String {
    // 128-bit FNV-1a hash across mime + image bytes for zero-dependency persistent cache keying
    let mut h1: u64 = 0xcbf29ce484222325;
    let mut h2: u64 = 0x84222325cbf29ce4;
    for img in images {
        for &b in img.mime.as_bytes().iter().chain(img.bytes.iter()) {
            h1 ^= b as u64;
            h1 = h1.wrapping_mul(0x100000001b3);
            h2 = h2.wrapping_mul(0x9e3779b97f4a7c15) ^ (b as u64);
        }
        h1 ^= 0xff;
        h2 ^= 0x55;
    }
    format!("v3:{:016x}{:016x}", h1, h2)
}

fn vision_cache_path() -> PathBuf {
    std::env::temp_dir().join("fci-studio-vision-cache.json")
}

fn load_vision_cache() -> serde_json::Map<String, serde_json::Value> {
    let path = vision_cache_path();
    if let Ok(raw) = std::fs::read_to_string(path) {
        if let Ok(serde_json::Value::Object(map)) = serde_json::from_str(&raw) {
            return map;
        }
    }
    serde_json::Map::new()
}

fn save_vision_cache(map: &serde_json::Map<String, serde_json::Value>) {
    let path = vision_cache_path();
    let tmp = std::env::temp_dir().join(format!("fci-studio-vision-cache.{}.tmp", std::process::id()));
    if let Ok(json) = serde_json::to_string(map) {
        if std::fs::write(&tmp, json).is_ok() {
            let _ = std::fs::rename(&tmp, &path);
        }
    }
}

pub async fn describe_style_images_request(
    payload: OpenAiDescribeStylePayload,
) -> Result<OpenAiDescribeStyleResult, String> {
    let resolved_key = resolve_api_key(&payload.api_key)?;
    if payload.images.is_empty() {
        return Err("No attachment provided.".to_string());
    }

    let images_slice: Vec<OpenAiStyleImageInput> = payload.images.into_iter().take(2).collect();
    let cache_key = compute_style_cache_key(&images_slice);
    let mut cache_map = load_vision_cache();
    if let Some(cached_desc) = cache_map.get(&cache_key).and_then(|v| v.as_str()) {
        let desc = cached_desc.to_string();
        return Ok(OpenAiDescribeStyleResult {
            description: desc,
            cached: true,
            usage: None,
        });
    }

    let url = format!("{}/v1/chat/completions", resolve_base_url(&payload.endpoint));
    let mut content = vec![serde_json::json!({
        "type": "text",
        "text": "Analyze the attached reference image(s) for exact multi-angle fixture & environment consistency. Describe in 70-100 words: (1) EXACT design of every permanent wall-mounted fixture (lamp/sconce shape, glass shade, metal bracket, finish, light bulb color, and which pillar/wall surface it is mounted on), (2) lighting warmth, direction, shadow softness, and color grading, (3) wall/plaster finish and movable floor props. STRICTLY IGNORE any people, faces, outfits, or poses."
    })];

    for img in images_slice {
        let mime = if img.mime.trim().is_empty() {
            "image/jpeg"
        } else {
            img.mime.trim()
        };
        let b64 = base64::engine::general_purpose::STANDARD.encode(&img.bytes);
        content.push(serde_json::json!({
            "type": "image_url",
            "image_url": {
                "url": format!("data:{};base64,{}", mime, b64),
                "detail": "high"
            }
        }));
    }

    let body = serde_json::json!({
        "model": "gpt-4o",
        "temperature": 0,
        "max_tokens": 260,
        "messages": [{ "role": "user", "content": content }]
    });

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())?;

    let response = client
        .post(&url)
        .bearer_auth(&resolved_key)
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let status = response.status();
    let json_val: serde_json::Value = response.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        let msg = json_val
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
            .unwrap_or("OpenAI Vision API request failed");
        return Err(format!("HTTP {}: {}", status, msg));
    }

    let description = json_val
        .get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c| c.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|c| c.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Failed to analyze attachment.".to_string())?;

    if cache_map.len() >= 64 {
        if let Some(oldest_key) = cache_map.keys().next().cloned() {
            cache_map.remove(&oldest_key);
        }
    }
    cache_map.insert(cache_key, serde_json::Value::String(description.clone()));
    save_vision_cache(&cache_map);

    Ok(OpenAiDescribeStyleResult {
        description,
        cached: false,
        usage: json_val.get("usage").cloned(),
    })
}
