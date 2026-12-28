/**
 * Native Tauri v2 IPC bridge.
 * Calls Rust backend commands with binary ArrayBuffers when running inside Tauri,
 * and cleanly returns null when running in standalone browser dev mode.
 */

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window
}

async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core")
  return invoke<T>(cmd, args)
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
  const buf = await invokeTauri<ArrayBuffer>("run_cutout", { rgb: rgbBytes })
  return new Uint8Array(buf)
}

export async function tauriDecontaminateRgba(imgData: ImageData): Promise<ImageData | null> {
  if (!isTauriRuntime()) return null
  const buf = await invokeTauri<ArrayBuffer>("decontaminate_rgba", {
    width: imgData.width,
    height: imgData.height,
    rgba: imgData.data,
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
  const buf = await invokeTauri<ArrayBuffer>("harmonize_rgba", {
    width: imgData.width,
    height: imgData.height,
    rgba: imgData.data,
    meanL,
    scaleL,
    deltaL,
    deltaA,
    deltaB,
    alphaBlend,
    wrapRgba: wrapSample ? wrapSample.data : null,
    wrapW: wrapSample?.width ?? 0,
    wrapH: wrapSample?.height ?? 0,
  })
  return new ImageData(new Uint8ClampedArray(buf), imgData.width, imgData.height)
}

export async function tauriRunUpscale(
  imageBytes: Uint8Array,
  scale: 2 | 4,
  tile: number
): Promise<Uint8Array | null> {
  if (!isTauriRuntime()) return null
  const buf = await invokeTauri<ArrayBuffer>("run_upscale", {
    image: imageBytes,
    scale,
    tile,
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
}): Promise<{ endpoint: string; images: Array<{ src: string; b64Json?: string }> } | null> {
  if (!isTauriRuntime()) return null
  const imageBytes = await Promise.all(
    params.images.map(async (f) => new Uint8Array(await f.arrayBuffer()))
  )
  const maskBytes = params.mask ? new Uint8Array(await params.mask.arrayBuffer()) : null
  const res = await invokeTauri<{ endpoint: string; imagesB64: string[] }>(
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
  }
}
