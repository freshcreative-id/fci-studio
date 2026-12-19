import { writePsd } from "ag-psd"
import { loadImageBitmap } from "@/lib/utils"

async function loadImageToCanvas(
  src: string,
  width?: number,
  height?: number
): Promise<HTMLCanvasElement> {
  const bitmap = await loadImageBitmap(src)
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
  originalLayerSrc,
  backgroundLayerSrc,
  subjectLayerSrc,
  shadowLayerSrc,
  shadowOpacity = 100,
  shadowEnabled = true,
  fileName,
  onSaveBlob,
}: {
  src: string
  originalLayerSrc?: string
  backgroundLayerSrc?: string
  subjectLayerSrc?: string
  shadowLayerSrc?: string
  shadowOpacity?: number
  shadowEnabled?: boolean
  fileName: string
  onSaveBlob?: (blob: Blob, finalFileName: string) => Promise<void>
}): Promise<void> {
  const hasLayers = Boolean(backgroundLayerSrc && subjectLayerSrc)
  const bgCanvas = await loadImageToCanvas(hasLayers ? backgroundLayerSrc! : src)
  const { width, height } = bgCanvas

  const originalLayer = originalLayerSrc
    ? [
        {
          name: "Original",
          canvas: await loadImageToCanvas(originalLayerSrc, width, height),
        },
      ]
    : []

  const children = hasLayers
    ? [
        ...originalLayer,
        { name: "Background", canvas: bgCanvas },
        ...(shadowLayerSrc
          ? [
              {
                name: "Shadow",
                canvas: await loadImageToCanvas(shadowLayerSrc, width, height),
                blendMode: "multiply" as const,
                opacity: Math.max(0, Math.min(1, shadowOpacity / 100)),
                hidden: !shadowEnabled,
              },
            ]
          : []),
        {
          name: "Subject",
          canvas: await loadImageToCanvas(subjectLayerSrc!, width, height),
        },
      ]
    : [...originalLayer, { name: "Result", canvas: bgCanvas }]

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
