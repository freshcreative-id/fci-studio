import OpenAI from "openai"
import { NextResponse } from "next/server"

import { readImageDimensions } from "@/lib/image-metadata"
import { resolveLocale, t } from "@/lib/i18n"
import {
  extractGeneratedImages,
  getImageApiError,
  getPayloadField,
  normalizeImageEndpoint,
  normalizeOpenAIBaseURL,
} from "@/lib/image-request"

export const runtime = "nodejs"
export const maxDuration = 120

const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const MAX_MASK_BYTES = 20 * 1024 * 1024
const MAX_REQUEST_BYTES = 60 * 1024 * 1024
const MIN_CUSTOM_DIMENSION = 64
const MAX_CUSTOM_DIMENSION = 8192
const GENERATE_SIZE_VALUES = new Set([
  "auto",
  "256x256",
  "512x512",
  "1024x1024",
  "1536x1024",
  "1024x1536",
  "1792x1024",
  "1024x1792",
  "2048x2048",
  "2048x1152",
  "3840x2160",
  "2160x3840",
])
const EDIT_SIZE_VALUES = new Set([
  "auto",
  "256x256",
  "512x512",
  "1024x1024",
  "1536x1024",
  "1024x1536",
  "2048x2048",
  "2048x1152",
  "3840x2160",
  "2160x3840",
])
const SUPPORTED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
])

function getText(formData: FormData, key: string, fallback = "") {
  const value = formData.get(key)

  return typeof value === "string" && value.trim() ? value.trim() : fallback
}

function getBackground(formData: FormData) {
  const value = getText(formData, "background", "auto")
  return value === "transparent" || value === "opaque" || value === "auto" ? value : "auto"
}

function getOutputFormat(formData: FormData) {
  const value = getText(formData, "outputFormat", "png")
  return value === "jpeg" || value === "webp" || value === "png" ? value : "png"
}

function getGenerateQuality(formData: FormData) {
  const value = getText(formData, "quality", "auto")
  return value === "auto" || value === "low" || value === "medium" || value === "high" || value === "standard" || value === "hd"
    ? value
    : "auto"
}

function normalizeCustomSize(value: string) {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, "").replace(/×/g, "x")
  const match = /^([1-9]\d{1,4})x([1-9]\d{1,4})$/.exec(normalized)

  if (!match) {
    return ""
  }

  const width = Number(match[1])
  const height = Number(match[2])

  if (
    width < MIN_CUSTOM_DIMENSION ||
    width > MAX_CUSTOM_DIMENSION ||
    height < MIN_CUSTOM_DIMENSION ||
    height > MAX_CUSTOM_DIMENSION
  ) {
    return ""
  }

  return `${width}x${height}`
}

function getSize(formData: FormData, supportedSizes: Set<string>) {
  const value = getText(formData, "size", "1024x1024")
  const normalizedCustomSize = normalizeCustomSize(value)

  if (supportedSizes.has(value)) {
    return value
  }

  return normalizedCustomSize || "1024x1024"
}

function getEditQuality(formData: FormData) {
  const value = getText(formData, "quality", "auto")
  return value === "auto" || value === "low" || value === "medium" || value === "high" || value === "standard"
    ? value
    : "auto"
}

function getGenerateSize(formData: FormData) {
  return getSize(formData, GENERATE_SIZE_VALUES)
}

function getEditSize(formData: FormData) {
  return getSize(formData, EDIT_SIZE_VALUES)
}

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") || "0")

  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    return NextResponse.json(
      { error: t(resolveLocale(request.headers.get("accept-language")), "proxyPayloadTooLarge") },
      { status: 413 }
    )
  }

  let locale = resolveLocale(request.headers.get("accept-language"))
  let endpoint = ""

  try {
    const incomingFormData = await request.formData()
    locale = resolveLocale(
      ((): string => {
        const value = incomingFormData.get("locale")
        return typeof value === "string" && value.trim()
          ? value.trim()
          : request.headers.get("accept-language") || ""
      })()
    )
    const apiKey = getText(incomingFormData, "apiKey", process.env.OPENAI_API_KEY || "")
    const prompt = getText(incomingFormData, "prompt")

    if (!apiKey) {
      return NextResponse.json({ error: t(locale, "proxyApiKeyRequired") }, { status: 400 })
    }

    if (!prompt) {
      return NextResponse.json({ error: t(locale, "proxyPromptRequired") }, { status: 400 })
    }

    const images = incomingFormData
      .getAll("images")
      .filter((value): value is File => value instanceof File && value.size > 0)
    const styleImages = incomingFormData
      .getAll("styleImages")
      .filter((value): value is File => value instanceof File && value.size > 0)

    for (const image of [...images, ...styleImages]) {
      if (!SUPPORTED_IMAGE_TYPES.has(image.type)) {
        return NextResponse.json(
          { error: t(locale, "proxyUnsupportedImageFormat", { name: image.name }) },
          { status: 400 }
        )
      }

      if (image.size > MAX_IMAGE_BYTES) {
        return NextResponse.json(
          { error: t(locale, "proxyImageTooLarge", { name: image.name }) },
          { status: 400 }
        )
      }
    }

    const model = getText(incomingFormData, "model", "gpt-image-2.6-sunburst")
    const maskField = incomingFormData.get("mask")
    const mask = maskField instanceof File && maskField.size > 0 ? maskField : null
    const preserveSubject = getText(incomingFormData, "preserveSubject", "") === "true"

    if (mask) {
      if (images.length === 0) {
        return NextResponse.json({ error: t(locale, "proxyMaskRequiresImage") }, { status: 400 })
      }

      if (mask.type !== "image/png") {
        return NextResponse.json({ error: t(locale, "proxyMaskInvalidFormat") }, { status: 400 })
      }

      if (mask.size > MAX_MASK_BYTES) {
        return NextResponse.json({ error: t(locale, "proxyMaskTooLarge") }, { status: 400 })
      }

      const readFileDimensions = async (file: File) => {
        const headBuf = Buffer.from(await file.slice(0, 65536).arrayBuffer())
        const headDims = readImageDimensions(headBuf, file.type)
        if (headDims || file.size <= 65536) return headDims
        return readImageDimensions(Buffer.from(await file.arrayBuffer()), file.type)
      }

      const maskDimensions = await readFileDimensions(mask)

      if (!maskDimensions) {
        return NextResponse.json({ error: t(locale, "proxyMaskInvalidFormat") }, { status: 400 })
      }

      const sourceDimensions = await readFileDimensions(images[0])

      if (
        sourceDimensions &&
        (sourceDimensions.width !== maskDimensions.width ||
          sourceDimensions.height !== maskDimensions.height)
      ) {
        return NextResponse.json({ error: t(locale, "proxyMaskSizeMismatch") }, { status: 400 })
      }
    }

    let effectivePrompt = prompt
    const editImages = styleImages.length > 0 ? [...images, ...styleImages] : images
    endpoint = normalizeImageEndpoint(getText(incomingFormData, "endpoint"), editImages.length > 0, locale)
    const baseURL = normalizeOpenAIBaseURL(getText(incomingFormData, "endpoint"), locale)
    // Region edits always return PNG to avoid mask-edge compression artifacts.
    const outputFormat = mask ? "png" : getOutputFormat(incomingFormData)
    const rawImageCount = Number(getText(incomingFormData, "imageCount", "1"))
    const background = getBackground(incomingFormData)
    const n = Number.isFinite(rawImageCount) ? Math.min(Math.max(Math.round(rawImageCount), 1), 4) : 1
    const client = new OpenAI({
      apiKey,
      baseURL,
      maxRetries: 0,
    })

    if (styleImages.length > 0) {
      // Pass the compact target (Image 1) + compressed style reference (Image 2+) directly
      // to the image model without an extra Vision API call or bloated blueprint text.

      const roles =
        "IMAGE ROLES: Image 1 is the target photo and the ONLY source of composition—keep its exact framing, crop, camera distance, and background architecture. " +
        "Image 2 is strictly a visual reference for the scene's decor, furniture, props, lighting warmth, and wall/floor styling—reproduce the exact same decor items, props, lighting, and atmosphere seen in Image 2 in Image 1's open space. Ignore Image 2's framing, zoom, and any people in it."
      effectivePrompt = `${roles}\n\n${prompt}`
    }

    if (preserveSubject && editImages.length > 0) {
      effectivePrompt =
        "CAMERA & GEOMETRY LOCK: Keep Image 1's exact camera angle, framing, zoom level, horizon line, and structural stair/floor/wall positions aligned (do NOT zoom, crop, tilt, or shift the steps).\n\n" +
        `USER EDIT INSTRUCTION (APPLY VISIBLY TO THE SCENE): ${effectivePrompt}\n` +
        "Make sure any requested props, decor, lighting, and atmosphere changes are clearly and tastefully added into the open space without blocking where the subject sits/stands.\n\n" +
        "CLEAN EMPTY PLATE (BACKGROUND ONLY): COMPLETELY REMOVE all people from Image 1 and seamlessly reconstruct the empty wall, stairs, floor, and background behind where they stood. Output an empty scene with ZERO people, ZERO body parts, ZERO clothing/shoes, and ZERO person shadows."
    }

    let payload: unknown
    let requestQuality = "auto"
    let requestSize = "1024x1024"

    if (editImages.length) {
      const quality = getEditQuality(incomingFormData)
      const size = getEditSize(incomingFormData)

      requestQuality = quality
      requestSize = size
      payload = await client.images.edit({
        background,
        image: editImages.length === 1 ? editImages[0] : editImages,
        mask: mask ?? undefined,
        model,
        n,
        output_format: outputFormat,
        prompt: effectivePrompt,
        quality,
        size: size as OpenAI.Images.ImageEditParams["size"],
      })
    } else {
      const quality = getGenerateQuality(incomingFormData)
      const size = getGenerateSize(incomingFormData)

      requestQuality = quality
      requestSize = size
      payload = await client.images.generate({
        background,
        model,
        n,
        output_format: outputFormat,
        prompt: effectivePrompt,
        quality,
        size: size as OpenAI.Images.ImageGenerateParams["size"],
      })
    }

    const generatedImages = extractGeneratedImages(payload, outputFormat)

    if (!generatedImages.length) {
      return NextResponse.json(
        {
          endpoint,
          error: t(locale, "proxyNoImageField"),
        },
        { status: 502 }
      )
    }

    return NextResponse.json({
      background: getPayloadField(payload, "background"),
      created: getPayloadField(payload, "created"),
      endpoint,
      images: generatedImages,
      model,
      outputFormat,
      quality: getPayloadField(payload, "quality") || requestQuality,
      size: getPayloadField(payload, "size") || requestSize,
      usage: getPayloadField(payload, "usage"),
    })
  } catch (error) {
    if (error instanceof OpenAI.APIError) {
      console.error("[/api/images] APIError:", error.status, error.message, error.error)
      return NextResponse.json(
        {
          endpoint,
          error: getImageApiError(error.error) || error.message || t(locale, "proxyRequestFailed", { status: error.status || 500 }),
        },
        { status: error.status || 500 }
      )
    }

    return NextResponse.json(
      {
        endpoint,
        error: error instanceof Error ? error.message : t(locale, "proxyGenerationFailed"),
      },
      { status: 500 }
    )
  }
}
