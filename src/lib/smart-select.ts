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
  const imageBlob = await res.blob()

  const { maskBlob } = await new Promise<{ maskBlob: Blob }>((resolve, reject) => {
    const worker = getSamWorker()
    const id = ++jobCounter

    const handleMessage = (event: MessageEvent) => {
      const msg = event.data
      if (!msg || msg.id !== id) return
      worker.removeEventListener("message", handleMessage)
      worker.removeEventListener("error", handleError)
      if (msg.type === "error") {
        reject(new Error(msg.error || "Smart select failed."))
      } else {
        resolve({ maskBlob: msg.maskBlob })
      }
    }

    const handleError = (err: ErrorEvent) => {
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
