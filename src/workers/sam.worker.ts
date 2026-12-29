/// <reference lib="webworker" />

import { AutoProcessor, RawImage, SamModel, env } from "@huggingface/transformers"

env.allowLocalModels = true
env.localModelPath = "/models/"
env.allowRemoteModels = false
// Disable WASM pthreads/proxy so Tauri WebView2 (no COOP/COEP) never hangs spawning workers
const onnxWasm = (env.backends as { onnx?: { wasm?: { numThreads?: number; proxy?: boolean } } })?.onnx?.wasm
if (onnxWasm) {
  onnxWasm.numThreads = 1
  onnxWasm.proxy = false
}

const MODEL_ID = "Xenova/slimsam-77-uniform"

type SamBundle = {
  model: Awaited<ReturnType<typeof SamModel.from_pretrained>>
  processor: Awaited<ReturnType<typeof AutoProcessor.from_pretrained>>
}

let bundlePromise: Promise<SamBundle> | null = null
let cachedKey = ""
let cachedRawImage: RawImage | null = null
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cachedEmbeddings: any = null

async function getBundle(): Promise<SamBundle> {
  if (!bundlePromise) {
    bundlePromise = (async () => {
      const [model, processor] = await Promise.all([
        SamModel.from_pretrained(MODEL_ID, { dtype: "q8" }),
        AutoProcessor.from_pretrained(MODEL_ID),
      ])
      return { model, processor }
    })()
  }
  return bundlePromise
}

self.onmessage = async (event: MessageEvent) => {
  const { id, type, imageBlob, imageKey, point, box } = event.data ?? {}
  try {
    if (type !== "segment") return
    const { model, processor } = await getBundle()

    if (imageKey !== cachedKey || !cachedRawImage || !cachedEmbeddings) {
      if (cachedEmbeddings && typeof cachedEmbeddings === "object") {
        for (const val of Object.values(cachedEmbeddings)) {
          if (val && typeof (val as { dispose?: () => void }).dispose === "function") {
            ;(val as { dispose: () => void }).dispose()
          }
        }
      }
      cachedRawImage = await RawImage.fromBlob(imageBlob)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const imageInputs = await (processor as any)(cachedRawImage)
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        cachedEmbeddings = await (model as any).get_image_embeddings(imageInputs)
      } finally {
        if (imageInputs && typeof imageInputs === "object") {
          for (const val of Object.values(imageInputs)) {
            if (val && typeof (val as { dispose?: () => void }).dispose === "function") {
              ;(val as { dispose: () => void }).dispose()
            }
          }
        }
      }
      cachedKey = imageKey
    }

    const w = cachedRawImage.width
    const h = cachedRawImage.height

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let inputs: any
    if (box) {
      const x1 = Math.max(0, Math.min(w - 1, Math.round(box.minX * w)))
      const y1 = Math.max(0, Math.min(h - 1, Math.round(box.minY * h)))
      const x2 = Math.max(x1 + 1, Math.min(w, Math.round(box.maxX * w)))
      const y2 = Math.max(y1 + 1, Math.min(h, Math.round(box.maxY * h)))
      const cx = Math.round((x1 + x2) / 2)
      const cy = Math.round((y1 + y2) / 2)
      // SamModel requires input_points alongside input_boxes.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputs = await (processor as any)(cachedRawImage, {
        input_boxes: [[[x1, y1, x2, y2]]],
        input_points: [[[cx, cy]]],
        input_labels: [[1]],
      })
    } else {
      const px = Math.max(0, Math.min(w - 1, Math.round(point.x * w)))
      const py = Math.max(0, Math.min(h - 1, Math.round(point.y * h)))
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputs = await (processor as any)(cachedRawImage, {
        input_points: [[[px, py]]],
        input_labels: [[1]],
      })
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const outputs = await (model as any)({
      ...cachedEmbeddings,
      ...(inputs.input_boxes ? { input_boxes: inputs.input_boxes } : {}),
      ...(inputs.input_points ? { input_points: inputs.input_points } : {}),
      ...(inputs.input_labels ? { input_labels: inputs.input_labels } : {}),
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const masks = await (processor as any).post_process_masks(
      outputs.pred_masks,
      inputs.original_sizes,
      inputs.reshaped_input_sizes
    )

    const scores = outputs.iou_scores.data as Float32Array
    let bestIdx = 0
    for (let i = 1; i < scores.length; i++) {
      if (scores[i] > scores[bestIdx]) bestIdx = i
    }

    const maskTensor = Array.isArray(masks[0]) ? masks[0][0] : masks[0]
    const dims: number[] = maskTensor.dims
    const mw = dims[dims.length - 1]
    const mh = dims[dims.length - 2]
    const numMasks = dims.length >= 3 ? dims[dims.length - 3] : 1
    const stride = mh * mw
    const offset = Math.min(bestIdx, numMasks - 1) * stride
    const maskData = maskTensor.data

    // Build a binary RGBA mask image (white where selected, transparent elsewhere).
    const rgba = new Uint8ClampedArray(mw * mh * 4)
    for (let i = 0; i < stride; i++) {
      const selected = Boolean(maskData[offset + i])
      if (selected) {
        const p = i * 4
        rgba[p] = 255
        rgba[p + 1] = 255
        rgba[p + 2] = 255
        rgba[p + 3] = 255
      }
    }

    const canvas = new OffscreenCanvas(mw, mh)
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Canvas 2D context unavailable.")
    ctx.putImageData(new ImageData(rgba, mw, mh), 0, 0)
    const maskBlob = await canvas.convertToBlob({ type: "image/png" })

    self.postMessage({ id, type: "done", maskBlob, width: mw, height: mh })
  } catch (error) {
    self.postMessage({
      id,
      type: "error",
      error: error instanceof Error ? error.message : "Smart select failed.",
    })
  }
}
