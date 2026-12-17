import { access, mkdir, rename, rm } from "node:fs/promises"
import { createWriteStream } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import * as ort from "onnxruntime-node"
import { NextResponse } from "next/server"

export const runtime = "nodejs"
export const maxDuration = 120

const MODELS_DIR = process.env.FCI_MODELS_DIR || path.join(process.cwd(), "tools", "birefnet")
const PORTRAIT_FP16_PATH = path.join(MODELS_DIR, "birefnet-portrait-fp16.onnx")
const PORTRAIT_FP16_URL =
  "https://huggingface.co/onnx-community/BiRefNet-portrait-ONNX/resolve/main/onnx/model_fp16.onnx"
const LEGACY_FP32_PATH = path.join(process.cwd(), "tools", "birefnet", "model.onnx")
const LEGACY_FP16_PATH = path.join(process.cwd(), "tools", "birefnet", "model_fp16.onnx")
const SIZE = 1024
const PIXEL_COUNT = SIZE * SIZE
const IDLE_UNLOAD_MS = 120_000
const MEAN = [0.485, 0.456, 0.406] as const
const STD = [0.229, 0.224, 0.225] as const

type CutoutProvider = "dml" | "cpu"

interface CutoutGlobalState {
  sessionPromise: Promise<{ session: ort.InferenceSession; provider: CutoutProvider }> | null
  queue: Promise<void>
  idleTimer: ReturnType<typeof setTimeout> | null
  tensorBuffer: Float32Array
  outputBuffer: Uint8Array
}

const globalForCutout = globalThis as typeof globalThis & {
  __fciCutoutState?: CutoutGlobalState
}

function getState(): CutoutGlobalState {
  if (!globalForCutout.__fciCutoutState) {
    globalForCutout.__fciCutoutState = {
      sessionPromise: null,
      queue: Promise.resolve(),
      idleTimer: null,
      tensorBuffer: new Float32Array(3 * PIXEL_COUNT),
      outputBuffer: new Uint8Array(PIXEL_COUNT),
    }
  }
  return globalForCutout.__fciCutoutState
}

function scheduleIdleUnload(state: CutoutGlobalState) {
  if (state.idleTimer) clearTimeout(state.idleTimer)
  state.idleTimer = setTimeout(() => {
    state.idleTimer = null
    const pending = state.sessionPromise
    state.sessionPromise = null
    if (pending) {
      pending
        .then(({ session }) => session.release())
        .catch(() => undefined)
    }
  }, IDLE_UNLOAD_MS)
  if (typeof state.idleTimer === "object" && "unref" in state.idleTimer) {
    state.idleTimer.unref()
  }
}

function runSerializedCutout<T>(task: () => Promise<T>): Promise<T> {
  const state = getState()
  const next = state.queue.then(task, task)
  state.queue = next.then(
    () => undefined,
    () => undefined
  )
  return next
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath)
    return true
  } catch {
    return false
  }
}

async function ensurePortraitModel(): Promise<string> {
  if (await fileExists(PORTRAIT_FP16_PATH)) return PORTRAIT_FP16_PATH

  await mkdir(MODELS_DIR, { recursive: true })
  const tmpPath = `${PORTRAIT_FP16_PATH}.tmp`
  await rm(tmpPath, { force: true })

  try {
    const response = await fetch(PORTRAIT_FP16_URL, { redirect: "follow" })
    if (!response.ok || !response.body) {
      throw new Error(`Failed to download BiRefNet-portrait model (${response.status}).`)
    }
    await pipeline(
      Readable.fromWeb(response.body as unknown as import("node:stream/web").ReadableStream),
      createWriteStream(tmpPath)
    )
    await rename(tmpPath, PORTRAIT_FP16_PATH)
    return PORTRAIT_FP16_PATH
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => undefined)
    if (await fileExists(LEGACY_FP16_PATH)) return LEGACY_FP16_PATH
    if (await fileExists(LEGACY_FP32_PATH)) return LEGACY_FP32_PATH
    throw err
  }
}

async function createCpuSession(
  modelPath: string
): Promise<{ session: ort.InferenceSession; provider: CutoutProvider }> {
  const cpuCount = Math.max(2, os.cpus().length)
  const intraThreads = Math.min(8, Math.max(2, Math.floor(cpuCount / 2)))
  const session = await ort.InferenceSession.create(modelPath, {
    executionProviders: ["cpu"],
    graphOptimizationLevel: "basic",
    executionMode: "sequential",
    intraOpNumThreads: intraThreads,
    interOpNumThreads: 1,
    enableCpuMemArena: false,
    enableMemPattern: false,
  })
  return { session, provider: "cpu" }
}

async function createPreferredSession(
  forceCpu = false
): Promise<{ session: ort.InferenceSession; provider: CutoutProvider }> {
  const modelPath = await ensurePortraitModel()
  if (!forceCpu) {
    try {
      const session = await ort.InferenceSession.create(modelPath, {
        executionProviders: ["dml"],
        graphOptimizationLevel: "basic",
        executionMode: "sequential",
        enableMemPattern: false,
      })
      return { session, provider: "dml" }
    } catch {
      // DirectML unavailable or OOM on this host; fall back to CPU with same model.
    }
  }
  const cpuFallbackPath = (await fileExists(LEGACY_FP32_PATH)) && modelPath === LEGACY_FP16_PATH
    ? LEGACY_FP32_PATH
    : modelPath
  return createCpuSession(cpuFallbackPath)
}

async function getSession(forceCpu = false): Promise<{ session: ort.InferenceSession; provider: CutoutProvider }> {
  const state = getState()
  if (forceCpu && state.sessionPromise) {
    const prev = state.sessionPromise
    state.sessionPromise = null
    await prev.then(({ session }) => session.release()).catch(() => undefined)
  }
  if (!state.sessionPromise) {
    state.sessionPromise = createPreferredSession(forceCpu).catch((error) => {
      state.sessionPromise = null
      throw error
    })
  }
  scheduleIdleUnload(state)
  return state.sessionPromise
}

async function inferMask(
  tensorData: Float32Array,
  out: Uint8Array,
  forceCpu = false
): Promise<Uint8Array> {
  const { session, provider } = await getSession(forceCpu)
  const inputName = session.inputNames[0] ?? "input_image"
  const outputName = session.outputNames[0] ?? "output_image"
  const inputTensor = new ort.Tensor("float32", tensorData, [1, 3, SIZE, SIZE])
  let results: ort.InferenceSession.OnnxValueMapType | null = null

  try {
    results = await session.run({ [inputName]: inputTensor })
  } catch (error) {
    if (provider === "dml" && !forceCpu) {
      return inferMask(tensorData, out, true)
    }
    throw error
  } finally {
    inputTensor.dispose()
  }

  try {
    const outputTensor = results[outputName] ?? Object.values(results)[0]
    if (!outputTensor) {
      throw new Error("BiRefNet returned no output tensor.")
    }
    const raw = outputTensor.data as Float32Array
    let needsSigmoid = false
    const eps = 1e-5
    for (let i = 0; i < raw.length; i += 1) {
      const v = raw[i]
      if (v < -eps || v > 1 + eps) {
        needsSigmoid = true
        break
      }
    }

    if (needsSigmoid) {
      for (let i = 0; i < PIXEL_COUNT; i += 1) {
        const prob = 1 / (1 + Math.exp(-raw[i]))
        out[i] = prob <= 0 ? 0 : prob >= 1 ? 255 : Math.round(prob * 255)
      }
    } else {
      for (let i = 0; i < PIXEL_COUNT; i += 1) {
        const v = raw[i]
        out[i] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255)
      }
    }

    return new Uint8Array(out)
  } finally {
    for (const tensor of Object.values(results)) {
      tensor.dispose()
    }
    scheduleIdleUnload(getState())
  }
}

export async function POST(request: Request) {
  try {
    const bodyBuffer = await request.arrayBuffer()
    const rgb = new Uint8Array(bodyBuffer)
    if (rgb.byteLength !== PIXEL_COUNT * 3) {
      return NextResponse.json(
        { error: `Expected ${PIXEL_COUNT * 3} RGB bytes, got ${rgb.byteLength}.` },
        { status: 400 }
      )
    }

    const maskBytes = await runSerializedCutout(async () => {
      const state = getState()
      const tensorData = state.tensorBuffer
      const inv255 = 1 / 255
      const rOffset = 0
      const gOffset = PIXEL_COUNT
      const bOffset = PIXEL_COUNT * 2
      const invStdR = 1 / STD[0]
      const invStdG = 1 / STD[1]
      const invStdB = 1 / STD[2]

      for (let i = 0; i < PIXEL_COUNT; i += 1) {
        const p = i * 3
        tensorData[rOffset + i] = (rgb[p] * inv255 - MEAN[0]) * invStdR
        tensorData[gOffset + i] = (rgb[p + 1] * inv255 - MEAN[1]) * invStdG
        tensorData[bOffset + i] = (rgb[p + 2] * inv255 - MEAN[2]) * invStdB
      }

      return inferMask(tensorData, state.outputBuffer)
    })

    return new Response(maskBytes.buffer as ArrayBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "no-store",
      },
    })
  } catch (error) {
    console.error("[/api/cutout] failed:", error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Cutout failed." },
      { status: 500 }
    )
  }
}
