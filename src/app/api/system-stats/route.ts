import os from "node:os"
import { NextResponse } from "next/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

interface CutoutStateSnapshot {
  sessionPromise?: Promise<{ provider?: string }> | null
  preferCpu?: boolean
}

let prevCpuSample: { idle: number; total: number } | null = null

function readCpuUsagePct(): number {
  const cpus = os.cpus()
  let idle = 0
  let total = 0
  for (const cpu of cpus) {
    const t = cpu.times
    idle += t.idle
    total += t.user + t.nice + t.sys + t.idle + t.irq
  }
  if (!prevCpuSample) {
    prevCpuSample = { idle, total }
    return 0
  }
  const idleDelta = idle - prevCpuSample.idle
  const totalDelta = total - prevCpuSample.total
  prevCpuSample = { idle, total }
  if (totalDelta <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((1 - idleDelta / totalDelta) * 100)))
}

export async function GET() {
  const totalBytes = os.totalmem()
  const freeBytes = os.freemem()
  const usedBytes = Math.max(0, totalBytes - freeBytes)
  const totalGb = totalBytes / (1024 * 1024 * 1024)
  const usedGb = usedBytes / (1024 * 1024 * 1024)
  const ramPct = totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0
  const cpuPct = readCpuUsagePct()

  const mem = process.memoryUsage()
  const serverRssMb = Math.round(mem.rss / (1024 * 1024))

  const cutoutState = (
    globalThis as typeof globalThis & { __fciCutoutState?: CutoutStateSnapshot }
  ).__fciCutoutState
  const cutoutLoaded = Boolean(cutoutState?.sessionPromise)
  const cutoutMode = cutoutState?.preferCpu ? "CPU" : "Auto/DML"

  const tier =
    totalGb <= 5.5 ? "4GB Eco" : totalGb <= 10.5 ? "8GB Balanced" : "16GB+ Pro"

  return NextResponse.json(
    {
      totalGb: Number(totalGb.toFixed(1)),
      usedGb: Number(usedGb.toFixed(1)),
      ramPct,
      cpuPct,
      serverRssMb,
      cpuCores: os.cpus().length,
      tier,
      cutoutLoaded,
      cutoutMode,
    },
    { headers: { "Cache-Control": "no-store" } }
  )
}
