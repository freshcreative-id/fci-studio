import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read blob."))
    reader.readAsDataURL(blob)
  })
}

export async function loadImageBitmap(src: string, resizeWidth?: number): Promise<ImageBitmap> {
  const res = await fetch(src)
  if (!res.ok) {
    throw new Error(`Failed to load image (${res.status}).`)
  }
  const blob = await res.blob()
  return createImageBitmap(blob, {
    imageOrientation: "from-image",
    ...(resizeWidth ? { resizeWidth, resizeQuality: "medium" as const } : {}),
  })
}

/**
 * Downscales and re-encodes an image file to a clean sRGB JPEG via OffscreenCanvas
 * (fixing EXIF orientation, stripping corrupt metadata/CMYK profiles, and capping size).
 */
export async function compressStyleReferenceFile(
  file: File,
  maxSide = 512,
  quality = 0.85
): Promise<File> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
  let canvas: OffscreenCanvas | null = null
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    const w = Math.max(64, Math.round(bitmap.width * scale))
    const h = Math.max(64, Math.round(bitmap.height * scale))
    canvas = new OffscreenCanvas(w, h)
    const ctx = canvas.getContext("2d")
    if (!ctx) return file
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = "high"
    ctx.drawImage(bitmap, 0, 0, w, h)
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality })
    const baseName = file.name.replace(/\.[^.]+$/, "") || "style-ref"
    return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" })
  } catch {
    return file
  } finally {
    bitmap.close()
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
  }
}
