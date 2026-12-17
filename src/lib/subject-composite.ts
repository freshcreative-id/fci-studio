const MODEL_INPUT_SIZE = 1024
const PIXEL_COUNT = MODEL_INPUT_SIZE * MODEL_INPUT_SIZE
const MAX_CUTOUT_CACHE = 4

const cutoutBlobCache = new Map<string, Blob>()

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read image blob."))
    reader.readAsDataURL(blob)
  })
}

function refineAlphaMask(src: Uint8Array, mw: number, mh: number): Uint8Array {
  const pixelCount = mw * mh
  const out = new Uint8Array(pixelCount)
  for (let i = 0; i < pixelCount; i += 1) {
    const a = src[i] ?? 0
    if (a <= 65) {
      out[i] = 0
    } else if (a >= 205) {
      out[i] = 255
    } else {
      out[i] = Math.round(((a - 65) / (205 - 65)) * 255)
    }
  }
  return out
}

/**
 * Gently removes old background color spill from semi-transparent edge pixels
 * without eating into cheeks/ears or smearing nearby dark clothing.
 */
function decontaminateEdges(data: Uint8ClampedArray, w: number, h: number): void {
  const radius = 2
  for (let y = 0; y < h; y += 1) {
    const rowOffset = y * w
    for (let x = 0; x < w; x += 1) {
      const idx = (rowOffset + x) * 4
      const a = data[idx + 3]
      if (a === 0 || a >= 225) continue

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
          const nIdx = (nRow + nx) * 4
          if (data[nIdx + 3] < 235) continue
          const dx = nx - x
          const d2 = dx * dx + dy * dy
          if (d2 < bestDistSq) {
            bestDistSq = d2
            bestIdx = nIdx
            if (d2 <= 1) break
          }
        }
        if (bestDistSq <= 1) break
      }

      if (bestIdx !== -1) {
        const weight = ((225 - a) / 225) * 0.55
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
 * Removes the background using server-side BiRefNet (onnxruntime-node)
 * and returns a transparent PNG Blob at original camera resolution.
 */
export async function removeBackgroundCutout(originalFile: File): Promise<Blob> {
  const cacheKey = `${originalFile.name}-${originalFile.size}-${originalFile.lastModified}`
  const cached = cutoutBlobCache.get(cacheKey)
  if (cached) {
    return cached
  }

  const bitmap = await createImageBitmap(originalFile, { imageOrientation: "from-image" })
  let inputCanvas: OffscreenCanvas | null = null
  let smallMaskCanvas: OffscreenCanvas | null = null
  let cutoutCanvas: OffscreenCanvas | null = null
  try {
    const origWidth = bitmap.width
    const origHeight = bitmap.height

    inputCanvas = new OffscreenCanvas(MODEL_INPUT_SIZE, MODEL_INPUT_SIZE)
    const inputCtx = inputCanvas.getContext("2d")
    if (!inputCtx) throw new Error("Canvas 2D context unavailable.")
    inputCtx.imageSmoothingEnabled = true
    inputCtx.imageSmoothingQuality = "high"
    inputCtx.drawImage(bitmap, 0, 0, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE)

    const rgba = inputCtx.getImageData(0, 0, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE).data
    const rgbBytes = new Uint8Array(PIXEL_COUNT * 3)
    for (let i = 0; i < PIXEL_COUNT; i += 1) {
      const s = i * 4
      const d = i * 3
      rgbBytes[d] = rgba[s]
      rgbBytes[d + 1] = rgba[s + 1]
      rgbBytes[d + 2] = rgba[s + 2]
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
    if (rawMask.byteLength !== PIXEL_COUNT) {
      throw new Error("Unexpected mask size from BiRefNet server.")
    }

    const sealedMask = refineAlphaMask(rawMask, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE)
    const maskRgba = new Uint8ClampedArray(PIXEL_COUNT * 4)
    for (let i = 0; i < PIXEL_COUNT; i += 1) {
      const o = i * 4
      maskRgba[o] = 255
      maskRgba[o + 1] = 255
      maskRgba[o + 2] = 255
      maskRgba[o + 3] = sealedMask[i]
    }

    smallMaskCanvas = new OffscreenCanvas(MODEL_INPUT_SIZE, MODEL_INPUT_SIZE)
    const smallMaskCtx = smallMaskCanvas.getContext("2d")
    if (!smallMaskCtx) throw new Error("Mask canvas context unavailable.")
    smallMaskCtx.putImageData(
      new ImageData(maskRgba, MODEL_INPUT_SIZE, MODEL_INPUT_SIZE),
      0,
      0
    )

    cutoutCanvas = new OffscreenCanvas(origWidth, origHeight)
    const cutoutCtx = cutoutCanvas.getContext("2d")
    if (!cutoutCtx) throw new Error("Cutout canvas context unavailable.")
    cutoutCtx.imageSmoothingEnabled = true
    cutoutCtx.imageSmoothingQuality = "high"
    cutoutCtx.drawImage(bitmap, 0, 0, origWidth, origHeight)
    cutoutCtx.globalCompositeOperation = "destination-in"
    cutoutCtx.drawImage(smallMaskCanvas, 0, 0, origWidth, origHeight)
    cutoutCtx.globalCompositeOperation = "source-over"

    const cutoutImg = cutoutCtx.getImageData(0, 0, origWidth, origHeight)
    decontaminateEdges(cutoutImg.data, origWidth, origHeight)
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
    if (inputCanvas) {
      inputCanvas.width = 0
      inputCanvas.height = 0
    }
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
