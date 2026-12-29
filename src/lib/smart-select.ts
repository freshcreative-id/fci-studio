let samWorker: Worker | null = null
let jobCounter = 0

function getSamWorker(): Worker {
  if (!samWorker) {
    samWorker = new Worker(new URL("../workers/sam.worker.ts", import.meta.url))
  }
  return samWorker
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
