"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import { ArrowDownToLine, RefreshCw } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { isTauriRuntime } from "@/lib/tauri-bridge"
import packageJson from "../../package.json"

type UpdaterStatus =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "downloaded"
  | "up-to-date"
  | "unconfigured"
  | "error"

interface UpdaterState {
  status: UpdaterStatus
  version: string | null
  releaseNotes?: string | null
  percent: number
  message: string | null
}

interface FciUpdaterBridge {
  getState: () => Promise<UpdaterState>
  check: () => Promise<UpdaterState>
  download: () => Promise<UpdaterState>
  install: () => Promise<void>
  onStateChange: (callback: (state: UpdaterState) => void) => () => void
}

declare global {
  interface Window {
    fciUpdater?: FciUpdaterBridge
  }
}

const tauriBridge: FciUpdaterBridge = {
  getState: async () => {
    const { invoke } = await import("@tauri-apps/api/core")
    return invoke<UpdaterState>("updater_get_state")
  },
  check: async () => {
    const { invoke } = await import("@tauri-apps/api/core")
    return invoke<UpdaterState>("updater_check", { currentVersion: packageJson.version })
  },
  download: async () => {
    const { invoke } = await import("@tauri-apps/api/core")
    return invoke<UpdaterState>("updater_download")
  },
  install: async () => {
    const { invoke } = await import("@tauri-apps/api/core")
    return invoke<void>("updater_install")
  },
  onStateChange: (callback) => {
    const timer = window.setInterval(() => {
      void tauriBridge.getState().then(callback).catch(() => {})
    }, 1000)
    return () => window.clearInterval(timer)
  },
}

const subscribeNoop = () => () => {}
const getServerBridge = () => undefined
const getClientBridge = () => {
  if (typeof window === "undefined") return undefined
  if (window.fciUpdater) return window.fciUpdater
  if (isTauriRuntime()) return tauriBridge
  return undefined
}

export function UpdateButton() {
  const bridge = useSyncExternalStore(subscribeNoop, getClientBridge, getServerBridge)
  const [state, setState] = useState<UpdaterState>({
    status: "idle",
    version: null,
    releaseNotes: null,
    percent: 0,
    message: null,
  })

  useEffect(() => {
    if (!bridge) return

    let active = true
    bridge.getState().then((initial) => {
      if (active && initial) setState(initial)
    }).catch(() => {})

    const unsubscribe = bridge.onStateChange((next) => {
      if (active && next) setState(next)
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [bridge])

  useEffect(() => {
    if (state.status !== "up-to-date") return
    const timer = setTimeout(() => {
      setState((prev) => (prev.status === "up-to-date" ? { ...prev, status: "idle" } : prev))
    }, 3000)
    return () => clearTimeout(timer)
  }, [state.status])

  if (!bridge) return null

  const isAvailable = state.status === "available"
  const isDownloaded = state.status === "downloaded"
  const isActionReady = isAvailable || isDownloaded
  const isBusy = state.status === "checking" || state.status === "downloading"

  const label = isDownloaded
    ? state.version
      ? `Install (${state.version})`
      : "Install"
    : isAvailable
      ? state.version
        ? `Update (${state.version})`
        : "Update"
      : state.status === "checking"
        ? "Checking..."
        : state.status === "downloading"
          ? `Downloading ${Math.round(state.percent)}%`
          : state.status === "up-to-date"
            ? "Up to date"
            : "Check for Update"

  async function handleClick() {
    if (!bridge || isBusy) return
    try {
      if (isDownloaded) {
        await bridge.install()
        return
      }
      if (isAvailable) {
        const next = await bridge.download()
        if (next) {
          setState(next)
          if (next.status === "error") {
            toast.error(next.message || "Failed to download update.")
          }
        }
        return
      }
      const next = await bridge.check()
      if (next) {
        setState(next)
        if (next.status === "unconfigured") {
          toast.info(next.message || "Auto-update is not configured yet.")
        } else if (next.status === "error") {
          toast.error(next.message || "Failed to check for updates.")
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update action failed.")
    }
  }

  return (
    <Button
      type="button"
      variant={isActionReady ? "default" : "outline"}
      disabled={isBusy}
      onClick={handleClick}
      className={
        isActionReady
          ? "h-8 w-[132px] justify-center gap-1.5 whitespace-nowrap rounded-full bg-emerald-600 px-3 text-[11px] font-semibold text-white shadow-sm hover:bg-emerald-500"
          : "h-8 w-[132px] justify-center gap-1.5 whitespace-nowrap rounded-full bg-muted/40 px-3 text-[11px] font-semibold shadow-sm"
      }
      title={
        isDownloaded
          ? "Click to restart and install update"
          : isAvailable
            ? `Click to download latest update (v${state.version ?? ""})`
            : "Check for FCI Studio updates"
      }
    >
      {isActionReady ? (
        <ArrowDownToLine className="h-3 w-3" />
      ) : (
        <RefreshCw className={`h-3 w-3 ${state.status === "checking" ? "animate-spin" : ""}`} />
      )}
      <span>{label}</span>
    </Button>
  )
}
