"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import { ArrowDownToLine, RefreshCw } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"

type UpdaterStatus =
  | "idle"
  | "checking"
  | "downloading"
  | "downloaded"
  | "up-to-date"
  | "unconfigured"
  | "error"

interface UpdaterState {
  status: UpdaterStatus
  version: string | null
  percent: number
  message: string | null
}

interface FciUpdaterBridge {
  getState: () => Promise<UpdaterState>
  check: () => Promise<UpdaterState>
  install: () => Promise<void>
  onStateChange: (callback: (state: UpdaterState) => void) => () => void
}

declare global {
  interface Window {
    fciUpdater?: FciUpdaterBridge
  }
}

const subscribeNoop = () => () => {}
const getServerBridge = () => undefined
const getClientBridge = () => (typeof window !== "undefined" ? window.fciUpdater : undefined)

export function UpdateButton() {
  const bridge = useSyncExternalStore(subscribeNoop, getClientBridge, getServerBridge)
  const [state, setState] = useState<UpdaterState>({
    status: "idle",
    version: null,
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

  const isDownloaded = state.status === "downloaded"
  const isBusy = state.status === "checking" || state.status === "downloading"

  const label = isDownloaded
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
    if (isDownloaded) {
      await bridge.install()
      return
    }
    const next = await bridge.check()
    setState(next)
    if (next.status === "unconfigured") {
      toast.info(next.message || "Auto-update is not configured yet.")
    } else if (next.status === "error") {
      toast.error(next.message || "Failed to check for updates.")
    }
  }

  return (
    <Button
      type="button"
      variant={isDownloaded ? "default" : "outline"}
      disabled={isBusy}
      onClick={handleClick}
      className={
        isDownloaded
          ? "h-10 w-[156px] justify-center gap-1.5 whitespace-nowrap rounded-full bg-emerald-600 px-4 text-xs font-semibold text-white shadow-sm hover:bg-emerald-500"
          : "h-10 w-[156px] justify-center gap-1.5 whitespace-nowrap rounded-full bg-muted/40 px-4 text-xs font-semibold shadow-sm"
      }
      title={isDownloaded ? "Click to restart and apply update" : "Check for FCI Studio updates"}
    >
      {isDownloaded ? (
        <ArrowDownToLine className="h-3.5 w-3.5" />
      ) : (
        <RefreshCw className={`h-3.5 w-3.5 ${state.status === "checking" ? "animate-spin" : ""}`} />
      )}
      <span>{label}</span>
    </Button>
  )
}
