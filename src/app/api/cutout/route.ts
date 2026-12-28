import { access } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import * as ort from "onnxruntime-node"
import { NextResponse } from "next/server"

export const runtime = "nodejs"
export const maxDuration = 300

const MODELS_DIR = process.env.FCI_MODELS_DIR || path.join(process.cwd(), "tools", "birefnet")
const HR_MATTING_FP16_PATH = path.join(MODELS_DIR, "birefnet-hr-matting-fp16.onnx")
const SIZE = 2048
const TOTAL_RAM_GB = os.totalmem() / (1024 * 1024 * 1024)
const IS_VERY_LOW_RAM = TOTAL_RAM_GB <= 5.5
const IS_LOW_RAM = TOTAL_RAM_GB <= 10.5
const IDLE_UNLOAD_MS = IS_VERY_LOW_RAM ? 2_000 : IS_LOW_RAM ? 15_000 : 90_000
const MEAN = [0.485, 0.456, 0.406] as const
const STD = [0.229, 0.224, 0.225] as const

type CutoutProvider = "dml" | "cpu"

interface CutoutGlobalState {
  sessionPromise: Promise<{ session: ort.InferenceSession; provider: CutoutProvider }> | null
  preferCpu: boolean
  queue: Promise<void>
  idleTimer: ReturnType<typeof setTimeout> | null
  bufferSize: number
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
      preferCpu: IS_VERY_LOW_RAM,
      queue: Promise.resolve(),
      idleTimer: null,
      bufferSize: 0,
      tensorBuffer: new Float32Array(0),
      outputBuffer: new Uint8Array(0),
    }
  }
  return globalForCutout.__fciCutoutState
}

function ensureBuffers(state: CutoutGlobalState, size: number) {
  const pixelCount = size * size
  if (state.bufferSize !== size || state.tensorBuffer.length !== 3 * pixelCount) {
    state.bufferSize = size
    state.tensorBuffer = new Float32Array(3 * pixelCount)
    state.outputBuffer = new Uint8Array(pixelCount)
  }
}

function scheduleIdleUnload(state: CutoutGlobalState) {
  if (state.idleTimer) clearTimeout(state.idleTimer)
  state.idleTimer = setTimeout(() => {
    state.idleTimer = null
    const pending = state.sessionPromise
    state.sessionPromise = null
    state.bufferSize = 0
    state.tensorBuffer = new Float32Array(0)
    state.outputBuffer = new Uint8Array(0)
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

async function ensureCutoutModel(): Promise<{ modelPath: string; size: number }> {
  if (await fileExists(HR_MATTING_FP16_PATH)) {
    return { modelPath: HR_MATTING_FP16_PATH, size: SIZE }
  }
  throw new Error(`Missing cutout ONNX model (${HR_MATTING_FP16_PATH}).`)
}

async function createCpuSession(
  modelPath: string
): Promise<{ session: ort.InferenceSession; provider: CutoutProvider }> {
  const cpuCount = Math.max(2, os.cpus().length)
  const maxThreads = IS_VERY_LOW_RAM ? 2 : IS_LOW_RAM ? 4 : 8
  const intraThreads = Math.min(maxThreads, Math.max(2, Math.floor(cpuCount / 2)))
  const session = await ort.InferenceSession.create(modelPath, {
    executionProviders: ["cpu"],
    graphOptimizationLevel: "basic",
    executionMode: "sequential",
    intraOpNumThreads: intraThreads,
    interOpNumThreads: 1,
    enableCpuMemArena: !IS_VERY_LOW_RAM,
    enableMemPattern: !IS_VERY_LOW_RAM,
  })
  return { session, provider: "cpu" }
}

async function createPreferredSession(
  forceCpu = false
): Promise<{ session: ort.InferenceSession; provider: CutoutProvider }> {
  const { modelPath } = await ensureCutoutModel()
  const state = getState()
  if (!forceCpu && !state.preferCpu) {
    try {
      const session = await ort.InferenceSession.create(modelPath, {
        executionProviders: ["dml"],
        graphOptimizationLevel: "basic",
        executionMode: "sequential",
        enableMemPattern: false,
      })
      return { session, provider: "dml" }
    } catch {
      // DirectML unavailable or OOM on this host; remember and fall back to CPU.
      state.preferCpu = true
    }
  }
  return createCpuSession(modelPath)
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
  size: number,
  forceCpu = false
): Promise<Uint8Array> {
  const pixelCount = size * size
  const state = getState()
  if (state.idleTimer) {
    clearTimeout(state.idleTimer)
    state.idleTimer = null
  }
  const { session, provider } = await getSession(forceCpu)
  const inputName = session.inputNames[0] ?? "input_image"
  const outputName = session.outputNames[0] ?? "output_image"
  const inputTensor = new ort.Tensor("float32", tensorData, [1, 3, size, size])
  let results: ort.InferenceSession.OnnxValueMapType | null = null

  try {
    results = await session.run({ [inputName]: inputTensor })
  } catch (error) {
    if (provider === "dml" && !forceCpu) {
      state.preferCpu = true
      return inferMask(tensorData, out, size, true)
    }
    throw error
  } finally {
    inputTensor.dispose()
  }

  let retryOnCpu = false
  try {
    const outputTensor = results[outputName] ?? Object.values(results)[0]
    if (!outputTensor) {
      throw new Error("BiRefNet returned no output tensor.")
    }
    const raw = outputTensor.data as Float32Array
    let needsSigmoid = false
    let nonFiniteCount = 0
    const eps = 1e-5
    for (let i = 0; i < raw.length; i += 1) {
      const v = raw[i]
      if (!Number.isFinite(v)) {
        nonFiniteCount += 1
        continue
      }
      if (v < -eps || v > 1 + eps) {
        needsSigmoid = true
      }
    }

    let fgCount = 0
    if (needsSigmoid) {
      for (let i = 0; i < pixelCount; i += 1) {
        const v = raw[i]
        if (!Number.isFinite(v)) {
          out[i] = 0
          continue
        }
        const prob = 1 / (1 + Math.exp(-v))
        const alpha = prob <= 0 ? 0 : prob >= 1 ? 255 : Math.round(prob * 255)
        out[i] = alpha
        if (alpha >= 40) fgCount += 1
      }
    } else {
      for (let i = 0; i < pixelCount; i += 1) {
        const v = raw[i]
        if (!Number.isFinite(v)) {
          out[i] = 0
          continue
        }
        const alpha = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255)
        out[i] = alpha
        if (alpha >= 40) fgCount += 1
      }
    }

    // Some low-end DirectML drivers silently produce NaN/all-zero FP16 output without throwing.
    if (provider === "dml" && !forceCpu && (nonFiniteCount > pixelCount * 0.05 || fgCount < 16)) {
      state.preferCpu = true
      retryOnCpu = true
    } else {
      return new Uint8Array(out)
    }
  } finally {
    for (const tensor of Object.values(results)) {
      tensor.dispose()
    }
    scheduleIdleUnload(getState())
  }

  if (retryOnCpu) {
    return inferMask(tensorData, out, size, true)
  }
  return new Uint8Array(out)
}

export async function GET() {
  try {
    const { modelPath, size } = await ensureCutoutModel()
    return NextResponse.json({ size, model: path.basename(modelPath) })
  } catch (error) {
    return NextResponse.json(
      { size: SIZE, error: error instanceof Error ? error.message : "Cutout model not found." },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
  try {
    const { size } = await ensureCutoutModel()
    const pixelCount = size * size
    const bodyBuffer = await request.arrayBuffer()
    const rgb = new Uint8Array(bodyBuffer)
    if (rgb.byteLength !== pixelCount * 3) {
      return NextResponse.json(
        { error: `Expected ${pixelCount * 3} RGB bytes, got ${rgb.byteLength}.` },
        { status: 400 }
      )
    }

    const maskBytes = await runSerializedCutout(async () => {
      const state = getState()
      ensureBuffers(state, size)
      const tensorData = state.tensorBuffer
      const inv255 = 1 / 255
      const rOffset = 0
      const gOffset = pixelCount
      const bOffset = pixelCount * 2
      const invStdR = 1 / STD[0]
      const invStdG = 1 / STD[1]
      const invStdB = 1 / STD[2]

      for (let i = 0; i < pixelCount; i += 1) {
        const p = i * 3
        tensorData[rOffset + i] = (rgb[p] * inv255 - MEAN[0]) * invStdR
        tensorData[gOffset + i] = (rgb[p + 1] * inv255 - MEAN[1]) * invStdG
        tensorData[bOffset + i] = (rgb[p + 2] * inv255 - MEAN[2]) * invStdB
      }

      return inferMask(tensorData, state.outputBuffer, size)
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
