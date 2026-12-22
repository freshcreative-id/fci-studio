import { execFile } from "node:child_process"
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { NextResponse } from "next/server"

const execFileAsync = promisify(execFile)

const UPSCAYL_BASE_DIR =
  process.env.FCI_UPSCAYL_DIR || path.join(process.cwd(), "tools", "upscayl-ncnn")
const UPSCAYL_EXE = path.join(
  UPSCAYL_BASE_DIR,
  "upscayl-bin-20251207-174704-windows",
  "upscayl-bin.exe"
)
const MODELS_DIR = path.join(UPSCAYL_BASE_DIR, "models")

// Serialize Vulkan GPU upscaling so batch requests never OOM VRAM by spawning parallel upscayl-bin processes.
let upscaleQueue: Promise<void> = Promise.resolve()

function runSerializedUpscale<T>(task: () => Promise<T>): Promise<T> {
  const next = upscaleQueue.then(task, task)
  upscaleQueue = next.then(
    () => undefined,
    () => undefined
  )
  return next
}

export async function POST(request: Request) {
  let tempDir: string | null = null
  try {
    try {
      await access(UPSCAYL_EXE)
    } catch {
      return NextResponse.json(
        { error: "Local upscaler binary not found." },
        { status: 503 }
      )
    }

    const body = (await request.json()) as {
      imageDataUrl?: string
      scale?: number
      tile?: number
    }
    const imageDataUrl = body?.imageDataUrl
    if (!imageDataUrl || !/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(imageDataUrl)) {
      return NextResponse.json({ error: "Invalid raster image data URL." }, { status: 400 })
    }

    const base64Marker = ";base64,"
    const markerIndex = imageDataUrl.indexOf(base64Marker)
    if (markerIndex === -1) {
      return NextResponse.json({ error: "Expected base64 image data URL." }, { status: 400 })
    }
    const base64Payload = imageDataUrl.slice(markerIndex + base64Marker.length)

    tempDir = await mkdtemp(path.join(os.tmpdir(), "fci-upscayl-"))
    const inputPath = path.join(tempDir, "input.png")
    const outputPath = path.join(tempDir, "output.png")

    await writeFile(inputPath, Buffer.from(base64Payload, "base64"))

    const scale = body.scale === 4 ? "4" : "2"
    const tile =
      typeof body.tile === "number" && Number.isFinite(body.tile)
        ? String(Math.max(32, Math.min(512, Math.round(body.tile))))
        : "128"
    const modelName = "remacri-4x"
    try {
      await access(path.join(MODELS_DIR, `${modelName}.bin`))
      await access(path.join(MODELS_DIR, `${modelName}.param`))
    } catch {
      return NextResponse.json(
        { error: `Upscale model "${modelName}" not found.` },
        { status: 503 }
      )
    }

    await runSerializedUpscale(() =>
      execFileAsync(
        UPSCAYL_EXE,
        [
          "-i",
          inputPath,
          "-o",
          outputPath,
          "-m",
          MODELS_DIR,
          "-n",
          modelName,
          "-s",
          scale,
          "-t",
          tile,
          "-f",
          "png",
        ],
        { timeout: 120_000, maxBuffer: 10 * 1024 * 1024 }
      )
    )

    const outBuffer = await readFile(outputPath)
    const outDataUrl = `data:image/png;base64,${outBuffer.toString("base64")}`
    return NextResponse.json({ dataUrl: outDataUrl })
  } catch (error) {
    console.error("[/api/upscale] failed:", error)
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Upscale failed.",
      },
      { status: 500 }
    )
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {})
    }
  }
}
