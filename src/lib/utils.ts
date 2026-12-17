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

export async function loadImageBitmap(src: string): Promise<ImageBitmap> {
  const res = await fetch(src)
  if (!res.ok) {
    throw new Error(`Failed to load image (${res.status}).`)
  }
  const blob = await res.blob()
  return createImageBitmap(blob, { imageOrientation: "from-image" })
}
