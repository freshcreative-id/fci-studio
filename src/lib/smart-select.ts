import { isTauriRuntime, tauriRunSam2Prompt } from "@/lib/tauri-bridge"

let samWorker: Worker | null = null
let jobCounter = 0

function getSamWorker(): Worker {
  if (!samWorker) {
    samWorker = new Worker(new URL("../workers/sam.worker.ts", import.meta.url))
  }
  return samWorker
}

export function canvasToSam2Rgb1024(
  source: HTMLCanvasElement | ImageBitmap
): Uint8Array {
  const S = 1024
  const tmp = new OffscreenCanvas(S, S)
  const tCtx = tmp.getContext("2d", { willReadFrequently: true })
  const rgb = new Uint8Array(S * S * 3)
  if (tCtx) {
    tCtx.fillStyle = "#808080"
    tCtx.fillRect(0, 0, S, S)
    tCtx.drawImage(source, 0, 0, S, S)
    const rgba = tCtx.getImageData(0, 0, S, S).data
    for (let i = 0; i < S * S; i += 1) {
      const s = i * 4
      const d = i * 3
      rgb[d] = rgba[s]
      rgb[d + 1] = rgba[s + 1]
      rgb[d + 2] = rgba[s + 2]
    }
  }
  tmp.width = 0
  tmp.height = 0
  return rgb
}

export async function runSmartSelectPoint({
  imageSrc,
  point,
  box,
}: {
  imageSrc: string
  point?: { x: number; y: number }
  box?: { minX: number; minY: number; maxX: number; maxY: number }
}): Promise<{ maskBlob: Blob; previewUrl: string }> {
  const res = await fetch(imageSrc)
  let imageBlob = await res.blob()

  if (isTauriRuntime()) {
    const bmp = await createImageBitmap(imageBlob)
    let rgb1024: Uint8Array
    try {
      rgb1024 = canvasToSam2Rgb1024(bmp)
    } finally {
      bmp.close()
    }
    const imageKey = `region:${imageSrc.slice(0, 64)}:${imageSrc.length}`
    const maskBytes = await tauriRunSam2Prompt(imageKey, rgb1024, { point, box })
    if (maskBytes && maskBytes.length >= 256 * 256) {
      const S = 256
      const maskCanvas = new OffscreenCanvas(S, S)
      const mCtx = maskCanvas.getContext("2d")
      const pCanvas = new OffscreenCanvas(S, S)
      const pCtx = pCanvas.getContext("2d")
      if (!mCtx || !pCtx) throw new Error("Canvas 2D context unavailable.")
      const mImg = mCtx.createImageData(S, S)
      const pImg = pCtx.createImageData(S, S)
      for (let i = 0; i < S * S; i += 1) {
        if (maskBytes[i] >= 128) {
          const o = i * 4
          mImg.data[o] = 255
          mImg.data[o + 1] = 255
          mImg.data[o + 2] = 255
          mImg.data[o + 3] = 255
          pImg.data[o] = 59
          pImg.data[o + 1] = 130
          pImg.data[o + 2] = 246
          pImg.data[o + 3] = 97
        }
      }
      mCtx.putImageData(mImg, 0, 0)
      pCtx.putImageData(pImg, 0, 0)
      const [maskBlob, previewBlob] = await Promise.all([
        maskCanvas.convertToBlob({ type: "image/png" }),
        pCanvas.convertToBlob({ type: "image/png" }),
      ])
      maskCanvas.width = 0
      maskCanvas.height = 0
      pCanvas.width = 0
      pCanvas.height = 0
      return { maskBlob, previewUrl: URL.createObjectURL(previewBlob) }
    }
  }

  // Downscale >1024px images before sending to SlimSAM (encoder uses 1024x1024 anyway)
  const srcBmp = await createImageBitmap(imageBlob)
  try {
    const maxDim = Math.max(srcBmp.width, srcBmp.height)
    if (maxDim > 1024) {
      const scale = 1024 / maxDim
      const sw = Math.max(64, Math.round(srcBmp.width * scale))
      const sh = Math.max(64, Math.round(srcBmp.height * scale))
      const tmp = new OffscreenCanvas(sw, sh)
      const tCtx = tmp.getContext("2d")
      if (tCtx) {
        tCtx.drawImage(srcBmp, 0, 0, sw, sh)
        imageBlob = await tmp.convertToBlob({ type: "image/png" })
      }
      tmp.width = 0
      tmp.height = 0
    }
  } finally {
    srcBmp.close()
  }

  const { maskBlob } = await new Promise<{ maskBlob: Blob }>((resolve, reject) => {
    const worker = getSamWorker()
    const id = ++jobCounter
    const timer = setTimeout(() => {
      worker.removeEventListener("message", handleMessage)
      worker.removeEventListener("error", handleError)
      reject(new Error("Smart select timed out."))
    }, 20_000)

    const handleMessage = (event: MessageEvent) => {
      const msg = event.data
      if (!msg || msg.id !== id) return
      clearTimeout(timer)
      worker.removeEventListener("message", handleMessage)
      worker.removeEventListener("error", handleError)
      if (msg.type === "error") {
        reject(new Error(msg.error || "Smart select failed."))
      } else {
        resolve({ maskBlob: msg.maskBlob })
      }
    }

    const handleError = (err: ErrorEvent) => {
      clearTimeout(timer)
      worker.removeEventListener("message", handleMessage)
      worker.removeEventListener("error", handleError)
      reject(new Error(err.message || "Smart select worker error."))
    }

    worker.addEventListener("message", handleMessage)
    worker.addEventListener("error", handleError)
    worker.postMessage({
      id,
      type: "segment",
      imageBlob,
      imageKey: imageSrc.slice(0, 128) + ":" + imageSrc.length,
      point,
      box,
    })
  })

  // Create a tinted blue overlay preview URL for RegionEditor.
  const bmp = await createImageBitmap(maskBlob)
  let canvas: OffscreenCanvas | null = null
  try {
    canvas = new OffscreenCanvas(bmp.width, bmp.height)
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Canvas 2D context unavailable.")
    ctx.drawImage(bmp, 0, 0)
    ctx.globalCompositeOperation = "source-in"
    ctx.fillStyle = "rgba(59, 130, 246, 0.38)"
    ctx.fillRect(0, 0, bmp.width, bmp.height)
    const previewBlob = await canvas.convertToBlob({ type: "image/png" })
    const previewUrl = URL.createObjectURL(previewBlob)
    return { maskBlob, previewUrl }
  } finally {
    bmp.close()
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
  }
}
