import { spawn } from "node:child_process"
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { NextResponse } from "next/server"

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

function runUpscaleWithIdleWatchdog(
  exePath: string,
  args: string[],
  idleTimeoutMs = 90_000,
  maxTotalMs = 900_000
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(exePath, args, { windowsHide: true })
    if (child.pid) {
      try {
        os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL)
      } catch {
        // ignore priority adjustment failures
      }
    }
    let outputTail = ""
    let settled = false
    let idleTimer: ReturnType<typeof setTimeout> | null = null
    let maxTimer: ReturnType<typeof setTimeout> | null = null

    const cleanup = () => {
      if (idleTimer) clearTimeout(idleTimer)
      if (maxTimer) clearTimeout(maxTimer)
    }

    const killAndReject = (errMsg: string) => {
      if (settled) return
      settled = true
      cleanup()
      let resolved = false
      const finish = () => {
        if (resolved) return
        resolved = true
        reject(new Error(errMsg))
      }
      child.once("close", finish)
      setTimeout(finish, 2000)
      try {
        child.kill("SIGKILL")
      } catch {
        finish()
      }
    }

    const resetIdle = () => {
      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = setTimeout(() => {
        killAndReject(`Upscaler stalled for ${Math.round(idleTimeoutMs / 1000)}s.\n${outputTail}`)
      }, idleTimeoutMs)
    }

    const appendOutput = (chunk: Buffer) => {
      outputTail = (outputTail + chunk.toString("utf8")).slice(-2000)
      resetIdle()
    }

    child.stdout?.on("data", appendOutput)
    child.stderr?.on("data", appendOutput)

    child.on("error", (err) => {
      if (settled) return
      settled = true
      cleanup()
      reject(err)
    })

    child.on("close", (code) => {
      if (settled) return
      settled = true
      cleanup()
      if (code === 0) {
        resolve()
      } else {
        reject(new Error(`Upscaler exited with code ${code}.\n${outputTail}`))
      }
    })

    resetIdle()
    maxTimer = setTimeout(() => {
      killAndReject(`Upscaler exceeded max ${Math.round(maxTotalMs / 60_000)}m limit.`)
    }, maxTotalMs)
  })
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

    const contentType = request.headers.get("content-type") || ""
    let inputBuffer: Buffer
    let scaleVal = 2
    let tileVal = 128
    let wantsBinary = false

    if (contentType.includes("multipart/form-data")) {
      wantsBinary = true
      const form = await request.formData()
      const file = form.get("image")
      if (!(file instanceof File) || file.size === 0) {
        return NextResponse.json({ error: "Missing image file." }, { status: 400 })
      }
      inputBuffer = Buffer.from(await file.arrayBuffer())
      scaleVal = Number(form.get("scale")) === 4 ? 4 : 2
      const parsedTile = Number(form.get("tile"))
      if (Number.isFinite(parsedTile)) tileVal = parsedTile
    } else {
      let body: { imageDataUrl?: string; scale?: number; tile?: number }
      try {
        body = (await request.json()) as {
          imageDataUrl?: string
          scale?: number
          tile?: number
        }
      } catch {
        return NextResponse.json({ error: "Invalid request body." }, { status: 400 })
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
      inputBuffer = Buffer.from(imageDataUrl.slice(markerIndex + base64Marker.length), "base64")
      scaleVal = body.scale === 4 ? 4 : 2
      if (typeof body.tile === "number" && Number.isFinite(body.tile)) tileVal = body.tile
    }

    tempDir = await mkdtemp(path.join(os.tmpdir(), "fci-upscayl-"))
    const inputPath = path.join(tempDir, "input.png")
    const outFormat = wantsBinary ? "jpg" : "png"
    const outputPath = path.join(tempDir, `output.${outFormat}`)

    await writeFile(inputPath, inputBuffer)

    const scale = scaleVal === 4 ? "4" : "2"
    const tile = String(Math.max(32, Math.min(512, Math.round(tileVal))))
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
      runUpscaleWithIdleWatchdog(UPSCAYL_EXE, [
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
        outFormat,
      ])
    )

    const outBuffer = await readFile(outputPath)
    if (wantsBinary) {
      return new NextResponse(new Uint8Array(outBuffer), {
        status: 200,
        headers: {
          "Content-Type": "image/jpeg",
          "Cache-Control": "no-store",
        },
      })
    }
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
