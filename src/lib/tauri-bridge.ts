/**
 * Native Tauri v2 IPC bridge.
 * Calls Rust backend commands with binary ArrayBuffers when running inside Tauri,
 * and cleanly returns null when running in standalone browser dev mode.
 */

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window
}

async function invokeTauri<T>(
  cmd: string,
  args?: Record<string, unknown> | Uint8Array | ArrayBuffer,
  options?: { headers: Record<string, string> }
): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core")
  return invoke<T>(cmd, args, options)
}

export async function tauriGetSystemStats(): Promise<{
  totalGb: number
  usedGb: number
  ramPct: number
  cpuPct: number
  appRssMb: number
  cpuCores: number
  tier: string
} | null> {
  if (!isTauriRuntime()) return null
  return invokeTauri("get_system_stats")
}

export async function tauriRunCutout(rgbBytes: Uint8Array): Promise<Uint8Array | null> {
  if (!isTauriRuntime()) return null
  const buf = await invokeWorkerOrLocal("cutout", "run_cutout", rgbBytes)
  return new Uint8Array(buf)
}

export async function tauriRunSam2Prompt(
  imageKey: string,
  rgb1024Bytes: Uint8Array,
  prompt: {
    point?: { x: number; y: number }
    box?: { minX: number; minY: number; maxX: number; maxY: number }
  }
): Promise<Uint8Array | null> {
  if (!isTauriRuntime()) return null
  const headers: Record<string, string> = { "x-image-key": imageKey }
  if (prompt.box) {
    headers["x-min-x"] = String(prompt.box.minX)
    headers["x-min-y"] = String(prompt.box.minY)
    headers["x-max-x"] = String(prompt.box.maxX)
    headers["x-max-y"] = String(prompt.box.maxY)
  }
  if (prompt.point) {
    headers["x-point-x"] = String(prompt.point.x)
    headers["x-point-y"] = String(prompt.point.y)
  }
  const buf = await invokeWorkerOrLocal("sam2", "run_sam2_box", rgb1024Bytes, headers)
  return new Uint8Array(buf)
}

export async function tauriUnloadSam2(): Promise<void> {
  if (!isTauriRuntime()) return
  try {
    await invokeTauri<void>("unload_sam2")
  } catch {
    // ignore
  }
}

export async function tauriDecontaminateRgba(imgData: ImageData): Promise<ImageData | null> {
  if (!isTauriRuntime()) return null
  const buf = await invokeTauri<ArrayBuffer>("decontaminate_rgba", imgData.data.buffer, {
    headers: {
      "x-width": String(imgData.width),
      "x-height": String(imgData.height),
    },
  })
  return new ImageData(new Uint8ClampedArray(buf), imgData.width, imgData.height)
}

export async function tauriHarmonizeRgba(
  imgData: ImageData,
  meanL: number,
  scaleL: number,
  deltaL: number,
  deltaA: number,
  deltaB: number,
  alphaBlend: number,
  wrapSample?: { data: Uint8ClampedArray; width: number; height: number } | null
): Promise<ImageData | null> {
  if (!isTauriRuntime()) return null
  let body: Uint8Array | ArrayBuffer
  if (wrapSample && wrapSample.data.byteLength > 0) {
    const merged = new Uint8Array(imgData.data.byteLength + wrapSample.data.byteLength)
    merged.set(imgData.data, 0)
    merged.set(wrapSample.data, imgData.data.byteLength)
    body = merged.buffer
  } else {
    body = imgData.data.buffer
  }
  const buf = await invokeTauri<ArrayBuffer>("harmonize_rgba", body, {
    headers: {
      "x-width": String(imgData.width),
      "x-height": String(imgData.height),
      "x-mean-l": String(meanL),
      "x-scale-l": String(scaleL),
      "x-delta-l": String(deltaL),
      "x-delta-a": String(deltaA),
      "x-delta-b": String(deltaB),
      "x-alpha-blend": String(alphaBlend),
      "x-wrap-w": String(wrapSample?.width ?? 0),
      "x-wrap-h": String(wrapSample?.height ?? 0),
    },
  })
  return new ImageData(new Uint8ClampedArray(buf), imgData.width, imgData.height)
}

export async function tauriRunUpscale(
  imageBytes: Uint8Array,
  scale: 2 | 4,
  tile: number
): Promise<Uint8Array | null> {
  if (!isTauriRuntime()) return null
  const buf = await invokeWorkerOrLocal("upscale", "run_upscale", imageBytes, {
    "x-scale": String(scale),
    "x-tile": String(tile),
  })
  return new Uint8Array(buf)
}

export async function tauriProxyOpenAiImages(params: {
  apiKey: string
  endpoint: string
  model: string
  prompt: string
  quality: string
  size: string
  background: string
  outputFormat: string
  imageCount: number
  images: File[]
  mask?: File | null
}): Promise<{
  endpoint: string
  images: Array<{ src: string; b64Json?: string }>
  usage?: Record<string, unknown>
} | null> {
  if (!isTauriRuntime()) return null
  const imageBytes = await Promise.all(
    params.images.map(async (f) => new Uint8Array(await f.arrayBuffer()))
  )
  const maskBytes = params.mask ? new Uint8Array(await params.mask.arrayBuffer()) : null
  const res = await invokeTauri<{
    endpoint: string
    imagesB64: string[]
    usage?: Record<string, unknown>
  }>(
    "proxy_openai_images",
    {
      payload: {
        apiKey: params.apiKey,
        endpoint: params.endpoint || "https://api.openai.com",
        model: params.model,
        prompt: params.prompt,
        quality: params.quality,
        size: params.size,
        background: params.background,
        outputFormat: params.outputFormat,
        imageCount: params.imageCount,
        images: imageBytes,
        mask: maskBytes,
      },
    }
  )
  const mime =
    params.outputFormat === "jpeg"
      ? "image/jpeg"
      : params.outputFormat === "webp"
        ? "image/webp"
        : "image/png"
  return {
    endpoint: res.endpoint,
    images: res.imagesB64.map((b64) => ({
      src: `data:${mime};base64,${b64}`,
      b64Json: b64,
    })),
    usage: res.usage,
  }
}

export async function tauriProxyOpenAiDescribeStyle(params: {
  apiKey: string
  endpoint: string
  images: File[]
}): Promise<{
  description: string
  cached: boolean
  usage?: { prompt_tokens?: number; completion_tokens?: number }
} | null> {
  if (!isTauriRuntime()) return null
  const encoded = await Promise.all(
    params.images.slice(0, 2).map(async (f) => ({
      mime: f.type || "image/jpeg",
      bytes: new Uint8Array(await f.arrayBuffer()),
    }))
  )
  return invokeTauri<{
    description: string
    cached: boolean
    usage?: { prompt_tokens?: number; completion_tokens?: number }
  }>("proxy_openai_describe_style", {
    payload: {
      apiKey: params.apiKey,
      endpoint: params.endpoint || "https://api.openai.com",
      images: encoded,
    },
  })
}

export async function tauriLoadConnectionSettings(): Promise<{
  remember: boolean
  apiKey: string
  endpoint: string
} | null> {
  if (!isTauriRuntime()) return null
  try {
    return await invokeTauri<{
      remember: boolean
      apiKey: string
      endpoint: string
    }>("load_connection_settings")
  } catch {
    return null
  }
}

export async function tauriSaveConnectionSettings(payload: {
  remember: boolean
  apiKey: string
  endpoint: string
}): Promise<void> {
  if (!isTauriRuntime()) return
  try {
    await invokeTauri<void>("save_connection_settings", { payload })
  } catch {
    // Non-fatal fallback to localStorage
  }
}

export interface RemoteWorkerClientConfig {
  mode: "local" | "remote"
  url: string
  pin: string
}

export interface WorkerStatus {
  enabled: boolean
  running: boolean
  paused: boolean
  port: number
  pin: string
  lanIp: string
  lanUrl: string
  protocol: number
  activeJobs: number
  completedJobs: number
  lastError: string | null
}

export interface RemoteHealthInfo {
  ok: boolean
  paused: boolean
  protocol: number
  activeJobs: number
  completedJobs: number
  hostName: string
}

const REMOTE_WORKER_STORAGE_KEY = "fci_remote_worker_v1"

export function getRemoteWorkerConfig(): RemoteWorkerClientConfig {
  if (typeof window === "undefined") {
    return { mode: "local", url: "", pin: "1234" }
  }
  try {
    const raw = window.localStorage.getItem(REMOTE_WORKER_STORAGE_KEY)
    if (!raw) return { mode: "local", url: "", pin: "1234" }
    const parsed = JSON.parse(raw) as Partial<RemoteWorkerClientConfig>
    return {
      mode: parsed.mode === "remote" ? "remote" : "local",
      url: typeof parsed.url === "string" ? parsed.url : "",
      pin: typeof parsed.pin === "string" ? parsed.pin : "1234",
    }
  } catch {
    return { mode: "local", url: "", pin: "1234" }
  }
}

export function setRemoteWorkerConfig(cfg: RemoteWorkerClientConfig): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(REMOTE_WORKER_STORAGE_KEY, JSON.stringify(cfg))
  } catch {
    // ignore storage errors
  }
}

async function invokeWorkerOrLocal(
  route: "cutout" | "sam2" | "upscale",
  localCmd: string,
  body: Uint8Array,
  headers?: Record<string, string>
): Promise<ArrayBuffer> {
  const remote = getRemoteWorkerConfig()
  if (remote.mode === "remote" && remote.url.trim()) {
    return invokeTauri<ArrayBuffer>("worker_remote_call", body, {
      headers: {
        ...(headers ?? {}),
        "x-worker-url": remote.url.trim(),
        "x-worker-pin": remote.pin.trim(),
        "x-worker-route": route,
      },
    })
  }
  return invokeTauri<ArrayBuffer>(localCmd, body, headers ? { headers } : undefined)
}

export async function tauriWorkerGetStatus(): Promise<WorkerStatus | null> {
  if (!isTauriRuntime()) return null
  return invokeTauri<WorkerStatus>("worker_get_status")
}

export async function tauriWorkerSetConfig(config: {
  enabled: boolean
  paused: boolean
  port: number
  pin: string
}): Promise<WorkerStatus | null> {
  if (!isTauriRuntime()) return null
  return invokeTauri<WorkerStatus>("worker_set_config", { config })
}

export async function tauriWorkerTestRemote(
  url: string,
  pin: string
): Promise<RemoteHealthInfo | null> {
  if (!isTauriRuntime()) return null
  return invokeTauri<RemoteHealthInfo>("worker_test_remote", { url, pin })
}
