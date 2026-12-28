"use client"

import { ActivityIcon } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { tauriGetSystemStats } from "@/lib/tauri-bridge"

interface SystemStats {
  totalGb: number
  usedGb: number
  ramPct: number
  cpuPct: number
  serverRssMb: number
  cpuCores: number
  tier: string
  cutoutLoaded: boolean
  cutoutMode: string
  jsHeapMb: number | null
}

const POLL_MS = 5_000

function readJsHeapMb(): number | null {
  if (typeof performance === "undefined") return null
  const mem = (performance as Performance & { memory?: { usedJSHeapSize?: number } }).memory
  if (!mem || typeof mem.usedJSHeapSize !== "number") return null
  return Math.round(mem.usedJSHeapSize / (1024 * 1024))
}

export function SystemMonitorBadge() {
  const [stats, setStats] = useState<SystemStats | null>(null)

  const refresh = useCallback(async () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return
    try {
      const native = await tauriGetSystemStats()
      if (native) {
        setStats({
          ...native,
          serverRssMb: native.appRssMb,
          cutoutLoaded: false,
          cutoutMode: "Rust",
          jsHeapMb: readJsHeapMb(),
        })
        return
      }
      const res = await fetch("/api/system-stats", { cache: "no-store" })
      if (!res.ok) return
      const data = (await res.json()) as Omit<SystemStats, "jsHeapMb">
      setStats({
        ...data,
        jsHeapMb: readJsHeapMb(),
      })
    } catch {
      // ignore transient network errors during dev/shutdown
    }
  }, [])

  useEffect(() => {
    const initial = window.setTimeout(() => {
      void refresh()
    }, 300)
    const timer = window.setInterval(() => {
      void refresh()
    }, POLL_MS)
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refresh()
      }
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      window.clearTimeout(initial)
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [refresh])

  if (!stats) return null

  const dotClass =
    stats.ramPct >= 85 || stats.cpuPct >= 90
      ? "bg-red-500"
      : stats.ramPct >= 70 || stats.cpuPct >= 75
        ? "bg-amber-400"
        : "bg-emerald-500"

  const appTotalMb = stats.serverRssMb + (stats.jsHeapMb ?? 0)
  const tooltip = [
    `System RAM: ${stats.usedGb} / ${stats.totalGb} GB (${stats.ramPct}%)`,
    `CPU Load: ${stats.cpuPct}% (${stats.cpuCores} threads)`,
    `App Server RSS: ${stats.serverRssMb} MB${stats.jsHeapMb !== null ? ` | UI Heap: ${stats.jsHeapMb} MB` : ""}`,
    `Profile: ${stats.tier}`,
  ].join("\n")

  return (
    <button
      type="button"
      onClick={() => void refresh()}
      title={tooltip}
      className="hidden items-center gap-1.5 rounded-md border bg-muted/30 px-2.5 py-1 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground lg:inline-flex"
    >
      <span className={`size-1.5 shrink-0 rounded-full ${dotClass}`} />
      <ActivityIcon className="size-3 shrink-0 opacity-75" />
      <span>
        RAM {stats.usedGb}/{stats.totalGb}G ({stats.ramPct}%)
      </span>
      <span className="opacity-40">·</span>
      <span>CPU {stats.cpuPct}%</span>
      <span className="opacity-40">·</span>
      <span>App {appTotalMb}M</span>
    </button>
  )
}
