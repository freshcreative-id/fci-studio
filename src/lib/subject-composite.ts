import { blobToDataUrl } from "@/lib/utils"
import { runDecontaminateInWorker } from "@/lib/pixel-worker"
import { isTauriRuntime, tauriDecontaminateRgba, tauriRunCutout } from "@/lib/tauri-bridge"

const MAX_CUTOUT_CACHE =
  typeof navigator !== "undefined" &&
  "deviceMemory" in navigator &&
  typeof (navigator as Navigator & { deviceMemory?: number }).deviceMemory === "number" &&
  ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4
    ? 1
    : 4

let cachedCutoutInputSize: Promise<number> | null = null

function getCutoutInputSize(): Promise<number> {
  if (isTauriRuntime()) {
    return Promise.resolve(1024)
  }
  if (!cachedCutoutInputSize) {
    cachedCutoutInputSize = fetch("/api/cutout")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { size?: number } | null) =>
        data?.size === 2048 || data?.size === 1024 ? data.size : 2048
      )
      .catch(() => 2048)
  }
  return cachedCutoutInputSize
}

const cutoutBlobCache = new Map<string, Blob>()

function refineAlphaMask(src: Uint8Array, mw: number, mh: number): Uint8Array {
  const pixelCount = mw * mh
  const out = new Uint8Array(pixelCount)
  for (let i = 0; i < pixelCount; i += 1) {
    const a = src[i] ?? 0
    if (a <= 16) {
      out[i] = 0
    } else if (a >= 244) {
      out[i] = 255
    } else {
      out[i] = Math.round(((a - 16) / (244 - 16)) * 255)
    }
  }
  return out
}

/**
 * Photoshop-style edge color decontamination: removes old background color spill
 * from semi-transparent hair & clothing fringes using nearest solid foreground pixels.
 */
async function decontaminateEdges(data: Uint8ClampedArray, w: number, h: number): Promise<void> {
  const radius = 3
  const u32 = new Uint32Array(data.buffer, data.byteOffset, w * h)
  const yieldEveryRows = w * h > 4_000_000 ? 384 : 0
  for (let y = 0; y < h; y += 1) {
    if (yieldEveryRows > 0 && y > 0 && y % yieldEveryRows === 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
    const rowOffset = y * w
    for (let x = 0; x < w; x += 1) {
      const p = rowOffset + x
      const a = u32[p] >>> 24
      if (a === 0 || a >= 242) continue

      let bestDistSq = 999
      let bestIdx = -1
      const yMin = Math.max(0, y - radius)
      const yMax = Math.min(h - 1, y + radius)
      const xMin = Math.max(0, x - radius)
      const xMax = Math.min(w - 1, x + radius)

      for (let ny = yMin; ny <= yMax; ny += 1) {
        const dy = ny - y
        const nRow = ny * w
        for (let nx = xMin; nx <= xMax; nx += 1) {
          const np = nRow + nx
          if (u32[np] >>> 24 < 245) continue
          const dx = nx - x
          const d2 = dx * dx + dy * dy
          if (d2 < bestDistSq) {
            bestDistSq = d2
            bestIdx = np * 4
            if (d2 <= 1) break
          }
        }
        if (bestDistSq <= 1) break
      }

      if (bestIdx !== -1) {
        const idx = p * 4
        const weight = ((242 - a) / 242) * 0.72
        const keep = 1 - weight
        data[idx] = (data[idx] * keep + data[bestIdx] * weight + 0.5) | 0
        data[idx + 1] = (data[idx + 1] * keep + data[bestIdx + 1] * weight + 0.5) | 0
        data[idx + 2] = (data[idx + 2] * keep + data[bestIdx + 2] * weight + 0.5) | 0
      }
    }
  }
}

/**
 * No-op preloader kept for compatibility; BiRefNet loads lazily on the server.
 */
export function preloadBiRefNet(_onProgress?: (progress: number) => void): Promise<void> {
  void _onProgress
  return Promise.resolve()
}

/**
 * Runs the server-side cutout model on a bitmap (squashed to 1024x1024) and returns the sealed alpha mask.
 */
async function inferSealedMask(bitmap: ImageBitmap): Promise<{ mask: Uint8Array; size: number }> {
  const modelSize = await getCutoutInputSize()
  const pixelCount = modelSize * modelSize
  let inputCanvas: OffscreenCanvas | null = null
  try {
    inputCanvas = new OffscreenCanvas(modelSize, modelSize)
    const inputCtx = inputCanvas.getContext("2d", { willReadFrequently: true })
    if (!inputCtx) throw new Error("Canvas 2D context unavailable.")
    inputCtx.imageSmoothingEnabled = true
    inputCtx.imageSmoothingQuality = "high"
    inputCtx.drawImage(bitmap, 0, 0, modelSize, modelSize)

    const rgba = inputCtx.getImageData(0, 0, modelSize, modelSize).data
    const rgbBytes = new Uint8Array(pixelCount * 3)
    for (let i = 0; i < pixelCount; i += 1) {
      const s = i * 4
      const d = i * 3
      rgbBytes[d] = rgba[s]
      rgbBytes[d + 1] = rgba[s + 1]
      rgbBytes[d + 2] = rgba[s + 2]
    }

    const tauriMask = await tauriRunCutout(rgbBytes)
    if (tauriMask) {
      if (tauriMask.byteLength !== pixelCount) {
        throw new Error("Unexpected mask size from Tauri cutout engine.")
      }
      return { mask: refineAlphaMask(tauriMask, modelSize, modelSize), size: modelSize }
    }

    const res = await fetch("/api/cutout", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: rgbBytes,
    })
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string }
      throw new Error(errData.error || `Cutout failed (${res.status}).`)
    }

    const rawMask = new Uint8Array(await res.arrayBuffer())
    if (rawMask.byteLength !== pixelCount) {
      throw new Error("Unexpected mask size from cutout server.")
    }
    return { mask: refineAlphaMask(rawMask, modelSize, modelSize), size: modelSize }
  } finally {
    if (inputCanvas) {
      inputCanvas.width = 0
      inputCanvas.height = 0
    }
  }
}

/**
 * Returns the subject silhouette (modelSize x modelSize alpha) for any image blob.
 */
export async function computeSubjectSilhouette(source: Blob): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(source, { imageOrientation: "from-image" })
  try {
    const { mask } = await inferSealedMask(bitmap)
    return mask
  } finally {
    bitmap.close()
  }
}

function hasNonEmptyMask(mask: Uint8Array, minForegroundPixels = 16): boolean {
  let count = 0
  for (let i = 0; i < mask.length; i += 1) {
    if (mask[i] >= 40) {
      count += 1
      if (count >= minForegroundPixels) return true
    }
  }
  return false
}

/**
 * Removes the background using server-side BiRefNet (onnxruntime-node)
 * and returns a transparent PNG Blob at original camera resolution.
 */
export async function removeBackgroundCutout(
  originalFile: File,
  options?: { bypassCache?: boolean }
): Promise<Blob> {
  const cacheKey = `${originalFile.name}-${originalFile.size}-${originalFile.lastModified}`
  const cached = options?.bypassCache ? undefined : cutoutBlobCache.get(cacheKey)
  if (cached) {
    return cached
  }

  const bitmap = await createImageBitmap(originalFile, { imageOrientation: "from-image" })
  let smallMaskCanvas: OffscreenCanvas | null = null
  let cutoutCanvas: OffscreenCanvas | null = null
  try {
    const origWidth = bitmap.width
    const origHeight = bitmap.height

    const { mask: sealedMask, size: modelSize } = await inferSealedMask(bitmap)
    if (!hasNonEmptyMask(sealedMask)) {
      throw new Error("Subject cutout failed: empty mask (no subject detected).")
    }
    const pixelCount = modelSize * modelSize
    const maskRgba = new Uint8ClampedArray(pixelCount * 4)
    for (let i = 0; i < pixelCount; i += 1) {
      const o = i * 4
      maskRgba[o] = 255
      maskRgba[o + 1] = 255
      maskRgba[o + 2] = 255
      maskRgba[o + 3] = sealedMask[i]
    }

    smallMaskCanvas = new OffscreenCanvas(modelSize, modelSize)
    const smallMaskCtx = smallMaskCanvas.getContext("2d", { willReadFrequently: true })
    if (!smallMaskCtx) throw new Error("Mask canvas context unavailable.")
    smallMaskCtx.putImageData(
      new ImageData(maskRgba, modelSize, modelSize),
      0,
      0
    )

    cutoutCanvas = new OffscreenCanvas(origWidth, origHeight)
    const cutoutCtx = cutoutCanvas.getContext("2d", { willReadFrequently: true })
    if (!cutoutCtx) throw new Error("Cutout canvas context unavailable.")
    cutoutCtx.imageSmoothingEnabled = true
    cutoutCtx.imageSmoothingQuality = "high"
    cutoutCtx.drawImage(bitmap, 0, 0, origWidth, origHeight)
    let cutoutImg = cutoutCtx.getImageData(0, 0, origWidth, origHeight)

    // Upscale mask on the same canvas without zeroing original RGB outside the mask,
    // so 4K Guided Filter sees the true background/subject boundary.
    cutoutCtx.clearRect(0, 0, origWidth, origHeight)
    cutoutCtx.drawImage(smallMaskCanvas, 0, 0, origWidth, origHeight)
    const upscaledMask = cutoutCtx.getImageData(0, 0, origWidth, origHeight).data
    const rgbaOut = cutoutImg.data
    for (let i = 3; i < rgbaOut.length; i += 4) {
      rgbaOut[i] = upscaledMask[i]
    }
    const workerResult =
      (await tauriDecontaminateRgba(cutoutImg)) ?? (await runDecontaminateInWorker(cutoutImg))
    if (workerResult) {
      cutoutImg = workerResult
    } else {
      await decontaminateEdges(cutoutImg.data, origWidth, origHeight)
    }
    cutoutCtx.putImageData(cutoutImg, 0, 0)

    const cutoutBlob = await cutoutCanvas.convertToBlob({ type: "image/webp", quality: 0.94 })
    if (cutoutBlobCache.size >= MAX_CUTOUT_CACHE) {
      const oldestKey = cutoutBlobCache.keys().next().value
      if (oldestKey) {
        cutoutBlobCache.delete(oldestKey)
      }
    }
    cutoutBlobCache.set(cacheKey, cutoutBlob)
    return cutoutBlob
  } finally {
    bitmap.close()
    if (smallMaskCanvas) {
      smallMaskCanvas.width = 0
      smallMaskCanvas.height = 0
    }
    if (cutoutCanvas) {
      cutoutCanvas.width = 0
      cutoutCanvas.height = 0
    }
  }
}

/**
 * Removes the background from a single image file and returns a transparent WebP data URL.
 */
export async function cutoutOriginalSubjectDataUrl(originalFile: File): Promise<string> {
  const blob = await removeBackgroundCutout(originalFile)
  return blobToDataUrl(blob)
}

/**
 * Prepares a matched (image, mask) pair for OpenAI /v1/images/edits so the API locks the
 * original subject + camera framing 1:1 while regenerating only the transparent background.
 * Reuses removeBackgroundCutout() so the 26MP cutout stays cached for post-generation composite.
 */
export async function prepareSubjectMaskEditPair(
  originalFile: File
): Promise<{ imageFile: File; maskFile: File }> {
  const cutoutBlob = await removeBackgroundCutout(originalFile)
  const [origBitmap, cutoutBitmap] = await Promise.all([
    createImageBitmap(originalFile, { imageOrientation: "from-image" }),
    createImageBitmap(cutoutBlob, { imageOrientation: "from-image" }),
  ])

  let imgCanvas: OffscreenCanvas | null = null
  let maskCanvas: OffscreenCanvas | null = null
  try {
    const maxSide = 1536
    const scale = Math.min(1, maxSide / Math.max(origBitmap.width, origBitmap.height))
    const ew = Math.max(64, Math.round(origBitmap.width * scale))
    const eh = Math.max(64, Math.round(origBitmap.height * scale))

    imgCanvas = new OffscreenCanvas(ew, eh)
    const imgCtx = imgCanvas.getContext("2d", { willReadFrequently: true })
    if (!imgCtx) throw new Error("Canvas 2D context unavailable.")
    imgCtx.imageSmoothingEnabled = true
    imgCtx.imageSmoothingQuality = "high"
    imgCtx.drawImage(origBitmap, 0, 0, ew, eh)

    maskCanvas = new OffscreenCanvas(ew, eh)
    const maskCtx = maskCanvas.getContext("2d", { willReadFrequently: true })
    if (!maskCtx) throw new Error("Mask canvas context unavailable.")
    maskCtx.imageSmoothingEnabled = true
    maskCtx.imageSmoothingQuality = "high"
    maskCtx.drawImage(cutoutBitmap, 0, 0, ew, eh)

    const maskImg = maskCtx.getImageData(0, 0, ew, eh)
    const srcAlpha = new Uint8Array(ew * eh)
    for (let i = 0; i < ew * eh; i += 1) {
      srcAlpha[i] = maskImg.data[i * 4 + 3] >= 128 ? 1 : 0
    }

    // Erode protected subject inward by 3px so AI paints slightly under the edge (anti-halo).
    const erodeR = 3
    const out = new Uint8ClampedArray(ew * eh * 4)
    for (let y = 0; y < eh; y += 1) {
      const row = y * ew
      for (let x = 0; x < ew; x += 1) {
        if (srcAlpha[row + x] === 0) continue
        let keep = 1
        const y0 = Math.max(0, y - erodeR)
        const y1 = Math.min(eh - 1, y + erodeR)
        const x0 = Math.max(0, x - erodeR)
        const x1 = Math.min(ew - 1, x + erodeR)
        for (let ny = y0; ny <= y1 && keep; ny += 1) {
          const nrow = ny * ew
          for (let nx = x0; nx <= x1; nx += 1) {
            if (srcAlpha[nrow + nx] === 0) {
              keep = 0
              break
            }
          }
        }
        if (keep) {
          // Opaque = protected subject; transparent = editable background.
          out[(row + x) * 4 + 3] = 255
        }
      }
    }

    maskCtx.putImageData(new ImageData(out, ew, eh), 0, 0)

    const [imgBlob, maskBlob] = await Promise.all([
      imgCanvas.convertToBlob({ type: "image/jpeg", quality: 0.94 }),
      maskCanvas.convertToBlob({ type: "image/png" }),
    ])

    const baseName = originalFile.name.replace(/\.[^.]+$/, "") || "subject"
    return {
      imageFile: new File([imgBlob], `${baseName}.jpg`, { type: "image/jpeg" }),
      maskFile: new File([maskBlob], `${baseName}-mask.png`, { type: "image/png" }),
    }
  } finally {
    origBitmap.close()
    cutoutBitmap.close()
    if (imgCanvas) {
      imgCanvas.width = 0
      imgCanvas.height = 0
    }
    if (maskCanvas) {
      maskCanvas.width = 0
      maskCanvas.height = 0
    }
  }
}
