import { writePsd } from "ag-psd"

async function loadImageToCanvas(
  src: string,
  width?: number,
  height?: number
): Promise<HTMLCanvasElement> {
  const res = await fetch(src)
  const blob = await res.blob()
  const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" })
  try {
    const w = width ?? bitmap.width
    const h = height ?? bitmap.height
    const canvas = document.createElement("canvas")
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Canvas 2D context unavailable.")
    ctx.drawImage(bitmap, 0, 0, w, h)
    return canvas
  } finally {
    bitmap.close()
  }
}

export async function exportResultAsPsd({
  src,
  backgroundLayerSrc,
  subjectLayerSrc,
  fileName,
  onSaveBlob,
}: {
  src: string
  backgroundLayerSrc?: string
  subjectLayerSrc?: string
  fileName: string
  onSaveBlob?: (blob: Blob, finalFileName: string) => Promise<void>
}): Promise<void> {
  const hasLayers = Boolean(backgroundLayerSrc && subjectLayerSrc)
  const bgCanvas = await loadImageToCanvas(hasLayers ? backgroundLayerSrc! : src)
  const { width, height } = bgCanvas

  const children = hasLayers
    ? [
        { name: "Background", canvas: bgCanvas },
        {
          name: "Subject",
          canvas: await loadImageToCanvas(subjectLayerSrc!, width, height),
        },
      ]
    : [{ name: "Result", canvas: bgCanvas }]

  const buffer = writePsd({
    width,
    height,
    children,
  })

  const blob = new Blob([buffer], { type: "image/vnd.adobe.photoshop" })
  const finalName = fileName.endsWith(".psd") ? fileName : `${fileName}.psd`
  if (onSaveBlob) {
    await onSaveBlob(blob, finalName)
    return
  }
  const url = URL.createObjectURL(blob)
  try {
    const link = document.createElement("a")
    link.href = url
    link.download = finalName
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  } finally {
    URL.revokeObjectURL(url)
  }
}
