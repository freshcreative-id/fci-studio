/**
 * Generative fill pipeline, ported from toorop/fulla (MIT, plugin/src/{geometry,pipeline,prompts,providers/openai}.js).
 *
 * Instead of sending the whole photo, only a crop around the selection (plus a thin margin) goes to
 * the model, at no more pixels than the area has. The whole photo follows, reduced, as a scene
 * reference. The result is tone matched to the photo around the selection, then placed through a
 * feathered selection mask, so every pixel outside the lasso stays the original camera pixels.
 */

import { applyToneCorrection, fitTone, localTone } from "@/lib/tone-match"
import { blobToDataUrl, loadImageBitmap as loadBitmap } from "@/lib/utils"

export type FillAction = "remove" | "repair" | "fill"

type Size = { width: number; height: number }
type Rect = { left: number; top: number; right: number; bottom: number }

const CONTEXT = 0.05
const MIN_MARGIN = 16
const MAX_INPUT_SIDE = 2048
const SCENE_SIDE = 1024
const SCENE_MAX_SHARE = 0
const MASK_ANALYSIS_SIDE = 1024
const SHAPE_TOLERANCE = 0.15

const LEGACY_SIZES: Size[] = [
  { width: 1024, height: 1024 },
  { width: 1536, height: 1024 },
  { width: 1024, height: 1536 },
]

function fitOutputSize(w: number, h: number): Size {
  const aspect = w / h
  return LEGACY_SIZES.reduce((best, item) =>
    Math.abs(Math.log(item.width / item.height / aspect)) <
    Math.abs(Math.log(best.width / best.height / aspect))
      ? item
      : best
  )
}

function clampRect(r: Rect, docW: number, docH: number): Rect {
  return {
    left: Math.max(0, Math.floor(r.left)),
    top: Math.max(0, Math.floor(r.top)),
    right: Math.min(docW, Math.ceil(r.right)),
    bottom: Math.min(docH, Math.ceil(r.bottom)),
  }
}

function growSpan(a: number, b: number, len: number, max: number): [number, number] {
  const length = Math.min(len, max)
  const c = (a + b) / 2
  let lo = Math.round(c - length / 2)
  lo = Math.max(0, Math.min(lo, max - length))
  return [lo, lo + length]
}

/** The crop sent to the model: the selection plus context, at the target's aspect, inside the document. */
function computeCrop(docW: number, docH: number, selection: Rect, fit: (w: number, h: number) => Size) {
  const sel = clampRect(selection, docW, docH)
  const selW = sel.right - sel.left
  const selH = sel.bottom - sel.top
  if (selW <= 0 || selH <= 0) throw new Error("The selection is outside the image.")

  const margin = Math.max(MIN_MARGIN, Math.round(Math.max(selW, selH) * CONTEXT))
  const crop = clampRect(
    {
      left: sel.left - margin,
      top: sel.top - margin,
      right: sel.right + margin,
      bottom: sel.bottom + margin,
    },
    docW,
    docH
  )

  const target = fit(crop.right - crop.left, crop.bottom - crop.top)
  const aspect = target.width / target.height
  const cropW = crop.right - crop.left
  const cropH = crop.bottom - crop.top

  if (cropW / cropH < aspect) {
    ;[crop.left, crop.right] = growSpan(crop.left, crop.right, Math.round(cropH * aspect), docW)
  } else {
    ;[crop.top, crop.bottom] = growSpan(crop.top, crop.bottom, Math.round(cropW / aspect), docH)
  }

  return { crop, target, margin }
}

function inputSize(target: Size): Size {
  const k = Math.min(1, MAX_INPUT_SIDE / Math.max(target.width, target.height))
  return {
    width: Math.max(1, Math.round(target.width * k)),
    height: Math.max(1, Math.round(target.height * k)),
  }
}

/** What the model is asked to do. An empty prompt removes what is selected, like Photoshop's. */
function taskFor(userPrompt: string, action: FillAction, hasReferences = false) {
  const p = userPrompt.trim()
  const noExtra =
    action === "remove" || action === "repair"
      ? " Do not add new objects, people, text or logos."
      : ""
  if (p) {
    return `Edit the area to change as asked: "${p}". Match the surrounding lighting, perspective, colour, grain and focus so it blends in naturally.${noExtra}`
  }
  if (action === "fill" && hasReferences) {
    return "Place the object or style from the reference photo into the area to change, matching the surrounding lighting, perspective, colour, grain and focus so it blends in naturally."
  }
  return "Fill the area to change so it continues the surrounding image seamlessly: if something is there, remove it and rebuild what was behind it; if the area is empty, extend the scene into it. Do not add new objects, people, text or logos."
}

function alphaMaskPrompt(task: string, hasScene: boolean, referenceCount: number) {
  const refNote =
    referenceCount > 0
      ? hasScene
        ? `The remaining ${referenceCount === 1 ? "image is a reference photo" : `${referenceCount} images are reference photos`} showing the exact object or detail to insert into the masked area: match its appearance, details, and proportions naturally. `
        : `The additional ${referenceCount === 1 ? "image is a reference photo" : `${referenceCount} images are reference photos`} showing the exact object or detail to insert into the masked area: match its appearance, details, and proportions naturally. `
      : ""
  return (
    "Edit only the transparent area of the mask on the first image. " +
    (hasScene
      ? "The second image is the whole photograph, reduced, showing where this area sits: use it only to judge scale, light and perspective. Do not edit it or return it. "
      : "") +
    refNote +
    task +
    " Keep everything outside that area unchanged, with the same framing, perspective and lighting. No borders, text or watermarks."
  )
}

/** Dilates a binary mask (>127) by a square window of radius r, in O(n) with prefix sums. */
function dilateBinary(src: Uint8Array, w: number, h: number, r: number) {
  const horizontal = new Uint8Array(w * h)
  const out = new Uint8Array(w * h)
  const rowSum = new Int32Array(w + 1)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) rowSum[x + 1] = rowSum[x] + (src[y * w + x] > 127 ? 1 : 0)
    for (let x = 0; x < w; x++) {
      const lo = Math.max(0, x - r)
      const hi = Math.min(w, x + r + 1)
      horizontal[y * w + x] = rowSum[hi] - rowSum[lo] > 0 ? 255 : 0
    }
  }
  const colSum = new Int32Array(h + 1)
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) colSum[y + 1] = colSum[y] + (horizontal[y * w + x] > 127 ? 1 : 0)
    for (let y = 0; y < h; y++) {
      const lo = Math.max(0, y - r)
      const hi = Math.min(h, y + r + 1)
      out[y * w + x] = colSum[hi] - colSum[lo] > 0 ? 255 : 0
    }
  }
  return out
}

function disposeCanvas(canvas: OffscreenCanvas | null | undefined) {
  if (!canvas) return
  canvas.width = 0
  canvas.height = 0
}

function createCanvas(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas 2D context unavailable.")
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = "high"
  return { canvas, ctx }
}

async function normalizeReferenceFile(file: File, index: number): Promise<File> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
  let canvas: OffscreenCanvas | null = null
  try {
    const scale = Math.min(1, SCENE_SIDE / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const created = createCanvas(width, height)
    canvas = created.canvas
    created.ctx.drawImage(bitmap, 0, 0, width, height)
    const blob = await created.canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 })
    return new File([blob], `fci-fill-ref-${index + 1}.jpg`, { type: "image/jpeg" })
  } finally {
    bitmap.close()
    disposeCanvas(canvas)
  }
}

export type FillSession = {
  /** Files for the images/edits request: crop (mask applies to it), optional scene, optional references, alpha mask. */
  files: { image: File; scene: File | null; references: File[]; mask: File }
  prompt: string
  /** Output size to request, e.g. "1280x1536". */
  size: string
  /** Tone matches the model's result and places it through the auto-feathered selection. Returns a JPEG data URL. */
  place: (
    resultSrc: string,
    options?: { cutoutFn?: (file: File) => Promise<Blob> }
  ) => Promise<string>
  close: () => void
}

export async function createFillSession({
  baseSrc,
  maskBlob,
  action,
  prompt,
  referenceFiles,
}: {
  baseSrc: string
  maskBlob: Blob
  action: FillAction
  prompt: string
  referenceFiles?: File[]
}): Promise<FillSession> {
  const [baseBitmap, maskBitmap] = await Promise.all([loadBitmap(baseSrc), createImageBitmap(maskBlob)])
  const closeBitmaps = () => {
    baseBitmap.close()
    maskBitmap.close()
  }

  try {
    const docW = baseBitmap.width
    const docH = baseBitmap.height
    const maskScaleX = maskBitmap.width / docW
    const maskScaleY = maskBitmap.height / docH

    // 1. Selection bounds, measured on a reduced copy of the mask (alpha 0 = selected).
    const k = Math.min(1, MASK_ANALYSIS_SIDE / Math.max(maskBitmap.width, maskBitmap.height))
    const sw = Math.max(1, Math.round(maskBitmap.width * k))
    const sh = Math.max(1, Math.round(maskBitmap.height * k))
    const small = createCanvas(sw, sh)
    let smallData: Uint8ClampedArray
    try {
      small.ctx.drawImage(maskBitmap, 0, 0, sw, sh)
      smallData = small.ctx.getImageData(0, 0, sw, sh).data
    } finally {
      disposeCanvas(small.canvas)
    }
    let minX = sw
    let minY = sh
    let maxX = -1
    let maxY = -1
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        if (smallData[(y * sw + x) * 4 + 3] < 128) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }
    if (maxX < 0) throw new Error("The selection is empty.")
    const selection: Rect = {
      left: (minX / sw) * docW - 1,
      top: (minY / sh) * docH - 1,
      right: ((maxX + 1) / sw) * docW + 1,
      bottom: ((maxY + 1) / sh) * docH + 1,
    }

    // 2. Crop around the selection and the size the model works at.
    const { crop, target, margin } = computeCrop(docW, docH, selection, (w, h) =>
      fitOutputSize(w, h)
    )
    const cropW = crop.right - crop.left
    const cropH = crop.bottom - crop.top
    // Never more pixels than the area has: an upscaled image is soft, and the model copies the softness.
    const inp = cropW < target.width ? inputSize({ width: cropW, height: cropH }) : inputSize(target)

    // 3. The original pixels of the area, at the size sent.
    const orig = createCanvas(inp.width, inp.height)
    let origData: Uint8ClampedArray
    let imageBlob: Blob
    try {
      orig.ctx.drawImage(baseBitmap, crop.left, crop.top, cropW, cropH, 0, 0, inp.width, inp.height)
      origData = orig.ctx.getImageData(0, 0, inp.width, inp.height).data
      imageBlob = await orig.canvas.convertToBlob({ type: "image/jpeg", quality: 0.95 })
    } finally {
      disposeCanvas(orig.canvas)
    }

    // 4. Selection at that size, and the model's mask: the selection with a little room to blend.
    const selCanvas = createCanvas(inp.width, inp.height)
    let selAlpha: Uint8ClampedArray
    try {
      selCanvas.ctx.drawImage(
        maskBitmap,
        crop.left * maskScaleX,
        crop.top * maskScaleY,
        cropW * maskScaleX,
        cropH * maskScaleY,
        0,
        0,
        inp.width,
        inp.height
      )
      selAlpha = selCanvas.ctx.getImageData(0, 0, inp.width, inp.height).data
    } finally {
      disposeCanvas(selCanvas.canvas)
    }
    const selection8 = new Uint8Array(inp.width * inp.height)
    for (let i = 0; i < selection8.length; i++) selection8[i] = 255 - selAlpha[i * 4 + 3]

    const room = Math.max(2, Math.round(Math.max(inp.width, inp.height) * 0.01))
    const modelSel = dilateBinary(selection8, inp.width, inp.height, room)
    const maskImage = new ImageData(inp.width, inp.height)
    for (let i = 0; i < modelSel.length; i++) maskImage.data[i * 4 + 3] = modelSel[i] > 127 ? 0 : 255
    const maskCanvas = createCanvas(inp.width, inp.height)
    let maskPng: Blob
    try {
      maskCanvas.ctx.putImageData(maskImage, 0, 0)
      maskPng = await maskCanvas.canvas.convertToBlob({ type: "image/png" })
    } finally {
      disposeCanvas(maskCanvas.canvas)
    }

    // 5. The whole photo, reduced, so the model can judge scale, light and perspective.
    let sceneFile: File | null = null
    const share = (cropW * cropH) / (docW * docH)
    if (share < SCENE_MAX_SHARE) {
      const sk = Math.min(1, SCENE_SIDE / Math.max(docW, docH))
      const scene = createCanvas(Math.max(1, Math.round(docW * sk)), Math.max(1, Math.round(docH * sk)))
      try {
        scene.ctx.drawImage(baseBitmap, 0, 0, scene.canvas.width, scene.canvas.height)
        sceneFile = new File([await scene.canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 })], "fci-fill-scene.jpg", {
          type: "image/jpeg",
        })
      } finally {
        disposeCanvas(scene.canvas)
      }
    }

    const normalizedRefs =
      action === "fill" && referenceFiles?.length
        ? await Promise.all(referenceFiles.slice(0, 3).map((file, idx) => normalizeReferenceFile(file, idx)))
        : []

    const task = taskFor(action === "remove" ? "" : prompt, action, normalizedRefs.length > 0)

    return {
      files: {
        image: new File([imageBlob], "fci-fill-source.jpg", { type: "image/jpeg" }),
        scene: sceneFile,
        references: normalizedRefs,
        mask: new File([maskPng], "fci-fill-mask.png", { type: "image/png" }),
      },
      prompt: alphaMaskPrompt(task, Boolean(sceneFile), normalizedRefs.length),
      size: `${target.width}x${target.height}`,
      close: closeBitmaps,
      place: async (resultSrc, options) => {
        const resultBitmap = await loadBitmap(resultSrc)
        let measCanvas: OffscreenCanvas | null = null
        let tileCanvas: OffscreenCanvas | null = null
        let selBufCanvas: OffscreenCanvas | null = null
        let softCanvas: OffscreenCanvas | null = null
        let layerCanvas: OffscreenCanvas | null = null
        let outCanvas: OffscreenCanvas | null = null
        try {
          const want = target.width / target.height
          const got = resultBitmap.width / resultBitmap.height
          if (Math.abs(Math.log(got / want)) >= SHAPE_TOLERANCE) {
            throw new Error(
              "The model sent back a picture of the wrong shape. Nothing was changed: try again."
            )
          }

          // Tone matching: compare the result with the original around the selection.
          const meas = createCanvas(inp.width, inp.height)
          measCanvas = meas.canvas
          meas.ctx.drawImage(resultBitmap, 0, 0, inp.width, inp.height)
          const measData = meas.ctx.getImageData(0, 0, inp.width, inp.height).data
          disposeCanvas(measCanvas)
          measCanvas = null
          const area = {
            orig: origData,
            tile: measData,
            mask: selection8,
            width: inp.width,
            height: inp.height,
          }
          const blendGap = (margin / 2) * (inp.width / cropW)
          const fit = fitTone({ ...area, gap: blendGap })
          const local = localTone({ ...area, gap: room + 1, fit })

          const tile = createCanvas(resultBitmap.width, resultBitmap.height)
          tileCanvas = tile.canvas
          tile.ctx.drawImage(resultBitmap, 0, 0)
          if (fit || local) {
            const tileImage = tile.ctx.getImageData(0, 0, tile.canvas.width, tile.canvas.height)
            applyToneCorrection(tileImage.data, tile.canvas.width, tile.canvas.height, fit, local)
            tile.ctx.putImageData(tileImage, 0, 0)
          }

          // Smooth adaptive feathered selection mask (0.8% of crop long edge, 6..40px) for seamless transitions.
          const feather = Math.max(6, Math.min(40, Math.round(Math.max(cropW, cropH) * 0.008)))
          const pad = Math.ceil(feather * 3)
          const sel = createCanvas(cropW + pad * 2, cropH + pad * 2)
          selBufCanvas = sel.canvas
          sel.ctx.fillStyle = "#fff"
          sel.ctx.fillRect(pad, pad, cropW, cropH)
          sel.ctx.globalCompositeOperation = "destination-out"
          sel.ctx.drawImage(
            maskBitmap,
            crop.left * maskScaleX,
            crop.top * maskScaleY,
            cropW * maskScaleX,
            cropH * maskScaleY,
            pad,
            pad,
            cropW,
            cropH
          )
          sel.ctx.globalCompositeOperation = "source-over"
          if (pad > 0) {
            const c = sel.canvas
            if (crop.left === 0) sel.ctx.drawImage(c, pad, pad, 1, cropH, 0, pad, pad, cropH)
            if (crop.right === docW) sel.ctx.drawImage(c, pad + cropW - 1, pad, 1, cropH, pad + cropW, pad, pad, cropH)
            if (crop.top === 0) sel.ctx.drawImage(c, 0, pad, c.width, 1, 0, 0, c.width, pad)
            if (crop.bottom === docH) sel.ctx.drawImage(c, 0, pad + cropH - 1, c.width, 1, 0, pad + cropH, c.width, pad)
          }
          const soft = createCanvas(sel.canvas.width, sel.canvas.height)
          softCanvas = soft.canvas
          if (feather > 0) soft.ctx.filter = `blur(${feather}px)`
          soft.ctx.drawImage(sel.canvas, 0, 0)
          soft.ctx.filter = "none"
          disposeCanvas(selBufCanvas)
          selBufCanvas = null

          // Result scaled to the crop, clipped by the soft selection, over the untouched original (or transparent cutout layer).
          const layer = createCanvas(cropW, cropH)
          layerCanvas = layer.canvas
          if (options?.cutoutFn) {
            const tileBlob = await tile.canvas.convertToBlob({ type: "image/png" })
            disposeCanvas(tileCanvas)
            tileCanvas = null
            const tileFile = new File([tileBlob], "fill-cutout.png", { type: "image/png" })
            const cutoutBlob = await options.cutoutFn(tileFile)
            const cutoutBitmap = await createImageBitmap(cutoutBlob, {
              imageOrientation: "from-image",
            })
            try {
              layer.ctx.drawImage(cutoutBitmap, 0, 0, cropW, cropH)
            } finally {
              cutoutBitmap.close()
            }
          } else {
            layer.ctx.drawImage(tile.canvas, 0, 0, cropW, cropH)
            disposeCanvas(tileCanvas)
            tileCanvas = null
          }
          layer.ctx.globalCompositeOperation = "destination-in"
          layer.ctx.drawImage(soft.canvas, pad, pad, cropW, cropH, 0, 0, cropW, cropH)
          layer.ctx.globalCompositeOperation = "source-over"
          disposeCanvas(softCanvas)
          softCanvas = null

          const out = createCanvas(docW, docH)
          outCanvas = out.canvas
          if (!options?.cutoutFn) {
            out.ctx.drawImage(baseBitmap, 0, 0)
          }
          out.ctx.drawImage(layer.canvas, crop.left, crop.top)
          disposeCanvas(layerCanvas)
          layerCanvas = null
          if (options?.cutoutFn) {
            return blobToDataUrl(
              await out.canvas.convertToBlob({ type: "image/webp", quality: 0.94 })
            )
          }
          return blobToDataUrl(await out.canvas.convertToBlob({ type: "image/jpeg", quality: 0.95 }))
        } finally {
          resultBitmap.close()
          disposeCanvas(measCanvas)
          disposeCanvas(tileCanvas)
          disposeCanvas(selBufCanvas)
          disposeCanvas(softCanvas)
          disposeCanvas(layerCanvas)
          disposeCanvas(outCanvas)
        }
      },
    }
  } catch (error) {
    closeBitmaps()
    throw error
  }
}
