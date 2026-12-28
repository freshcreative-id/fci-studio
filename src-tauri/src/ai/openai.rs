use reqwest::multipart::{Form, Part};
use serde::{Deserialize, Serialize};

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
}

pub async fn send_openai_image_request(payload: OpenAiImagePayload) -> Result<OpenAiImageResult, String> {
    let client = reqwest::Client::new();
    let base = payload.endpoint.trim().trim_end_matches('/');
    let is_edit = !payload.images.is_empty();
    let url = if is_edit {
        format!("{}/v1/images/edits", base)
    } else {
        format!("{}/v1/images/generations", base)
    };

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
            .bearer_auth(payload.api_key.trim())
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
            .bearer_auth(payload.api_key.trim())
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
    })
}
