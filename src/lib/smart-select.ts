import { isTauriRuntime, tauriRunSam2Prompt } from "@/lib/tauri-bridge"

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
  const imageBlob = await res.blob()

  if (!isTauriRuntime()) {
    throw new Error("Smart Select requires the FCI Studio desktop app (native SAM 2.1).")
  }

  const bmp = await createImageBitmap(imageBlob)
  let rgb1024: Uint8Array
  try {
    rgb1024 = canvasToSam2Rgb1024(bmp)
  } finally {
    bmp.close()
  }
  const mid = Math.floor(imageSrc.length / 2)
  const imageKey = `region:${imageSrc.slice(0, 32)}:${imageSrc.slice(mid, mid + 32)}:${imageSrc.slice(-48)}:${imageSrc.length}`
  const maskBytes = await tauriRunSam2Prompt(imageKey, rgb1024, { point, box })
  if (!maskBytes || maskBytes.length < 256 * 256) {
    throw new Error("SAM 2.1 failed to segment the selected region.")
  }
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
