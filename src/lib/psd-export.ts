import { writePsd } from "ag-psd"
import { loadImageBitmap } from "@/lib/utils"
import { applyHighlightsToCanvas, resolveLayerOrder, type ExtraImageLayer } from "@/lib/shadow-layer"

async function loadImageToCanvas(
  src: string,
  width?: number,
  height?: number,
  offsetX = 0,
  offsetY = 0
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
    ctx.drawImage(bitmap, offsetX, offsetY, w, h)
    return canvas
  } finally {
    bitmap.close()
  }
}

async function extraLayerToCanvas(
  layer: ExtraImageLayer,
  width: number,
  height: number
): Promise<HTMLCanvasElement> {
  const bitmap = await loadImageBitmap(layer.src)
  try {
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Canvas 2D context unavailable.")
    const scaleFactor = Math.max(0.2, Math.min(2, (layer.scale ?? 100) / 100))
    const baseScale = Math.min(width / bitmap.width, height / bitmap.height)
    const drawW = bitmap.width * baseScale * scaleFactor
    const drawH = bitmap.height * baseScale * scaleFactor
    const cx = width / 2 + (layer.offsetX / 100) * width
    const cy = height / 2 + (layer.offsetY / 100) * height
    const filterParts: string[] = []
    if ((layer.brightness ?? 100) !== 100) filterParts.push(`brightness(${layer.brightness}%)`)
    if ((layer.contrast ?? 100) !== 100) filterParts.push(`contrast(${layer.contrast}%)`)
    if ((layer.saturation ?? 100) !== 100) filterParts.push(`saturate(${layer.saturation}%)`)
    const warmth = layer.warmth ?? 0
    if (warmth > 0) filterParts.push(`sepia(${Math.min(100, warmth * 0.6)}%) saturate(${100 + warmth * 0.4}%)`)
    if (warmth < 0) filterParts.push(`hue-rotate(${warmth * 0.25}deg)`)
    if (filterParts.length > 0) {
      ctx.filter = filterParts.join(" ")
    }
    ctx.drawImage(bitmap, cx - drawW / 2, cy - drawH / 2, drawW, drawH)
    ctx.filter = "none"
    if (layer.highlights) {
      applyHighlightsToCanvas(ctx, width, height, layer.highlights)
    }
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
  subjectEnabled = true,
  backgroundEnabled = true,
  shadowOffsetX = 0,
  shadowOffsetY = 0,
  subjectOffsetX = 0,
  subjectOffsetY = 0,
  extraLayers = [],
  layerOrder,
  layerNames,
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
  subjectEnabled?: boolean
  backgroundEnabled?: boolean
  shadowOffsetX?: number
  shadowOffsetY?: number
  subjectOffsetX?: number
  subjectOffsetY?: number
  extraLayers?: ExtraImageLayer[]
  layerOrder?: string[]
  layerNames?: Record<string, string>
  fileName: string
  onSaveBlob?: (blob: Blob, finalFileName: string) => Promise<void>
}): Promise<void> {
  const hasLayers = Boolean(backgroundLayerSrc && subjectLayerSrc)
  const subjectCanvas = hasLayers ? await loadImageToCanvas(subjectLayerSrc!) : null
  const bgCanvas = hasLayers
    ? await loadImageToCanvas(backgroundLayerSrc!, subjectCanvas!.width, subjectCanvas!.height)
    : await loadImageToCanvas(src)
  const { width, height } = bgCanvas
  const shDx = Math.round((shadowOffsetX / 100) * width)
  const shDy = Math.round((shadowOffsetY / 100) * height)
  const fgDx = Math.round((subjectOffsetX / 100) * width)
  const fgDy = Math.round((subjectOffsetY / 100) * height)

  const originalLayer = originalLayerSrc
    ? [
        {
          name: "Original",
          canvas: await loadImageToCanvas(originalLayerSrc, width, height),
        },
      ]
    : []

  const extraById = new Map(extraLayers.map((l) => [`extra:${l.id}`, l]))
  const bottomToTop = resolveLayerOrder(Boolean(shadowLayerSrc), extraLayers, layerOrder).reverse()
  let usedSubjectCanvas = false
  const orderedLayers = hasLayers
    ? (
        await Promise.all(
          bottomToTop.map(async (id) => {
            if (id === "background") {
              return {
                name: layerNames?.background || "Background",
                canvas: bgCanvas,
                hidden: !backgroundEnabled,
              }
            }
            if (id === "shadow" && shadowLayerSrc) {
              return {
                name: layerNames?.shadow || "Shadow",
                canvas: await loadImageToCanvas(shadowLayerSrc, width, height, shDx, shDy),
                blendMode: "multiply" as const,
                opacity: Math.max(0, Math.min(1, shadowOpacity / 100)),
                hidden: !shadowEnabled,
              }
            }
            if (id === "subject") {
              if (fgDx === 0 && fgDy === 0 && subjectCanvas) {
                usedSubjectCanvas = true
                return {
                  name: layerNames?.subject || "Subject",
                  canvas: subjectCanvas,
                  hidden: !subjectEnabled,
                }
              }
              return {
                name: layerNames?.subject || "Subject",
                canvas: await loadImageToCanvas(subjectLayerSrc!, width, height, fgDx, fgDy),
                hidden: !subjectEnabled,
              }
            }
            if (id.startsWith("extra:")) {
              const l = extraById.get(id)
              if (l) {
                return {
                  name: l.name,
                  canvas: await extraLayerToCanvas(l, width, height),
                  blendMode: l.blendMode,
                  opacity: Math.max(0, Math.min(1, l.opacity / 100)),
                  hidden: !l.visible,
                }
              }
            }
            return null
          })
        )
      ).filter((x): x is NonNullable<typeof x> => x !== null)
    : []

  const children = hasLayers
    ? [...originalLayer, ...orderedLayers]
    : [...originalLayer, { name: "Result", canvas: bgCanvas }]

  let buffer: ArrayBuffer
  try {
    buffer = writePsd({
      width,
      height,
      children,
    })
  } finally {
    for (const child of children) {
      if (child.canvas) {
        child.canvas.width = 0
        child.canvas.height = 0
      }
    }
    if (subjectCanvas && !usedSubjectCanvas) {
      subjectCanvas.width = 0
      subjectCanvas.height = 0
    }
  }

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
