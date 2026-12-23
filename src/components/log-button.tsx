"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import { createPortal } from "react-dom"
import { CopyIcon, ScrollTextIcon, Trash2Icon, XIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  clearAppLogs,
  formatAppLogsForCopy,
  getAppLogsSnapshot,
  logAppEvent,
  markAppLogsRead,
  subscribeAppLogs,
} from "@/lib/app-logger"
import { cn } from "@/lib/utils"

const EMPTY_SNAPSHOT = { entries: [], unreadErrors: 0 }

export function LogButton() {
  const [open, setOpen] = useState(false)
  const { entries, unreadErrors } = useSyncExternalStore(
    subscribeAppLogs,
    getAppLogsSnapshot,
    () => EMPTY_SNAPSHOT
  )

  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      logAppEvent({
        level: "error",
        source: "Runtime",
        message: event.message || "Unhandled error",
        details: event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : undefined,
      })
    }
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason =
        event.reason instanceof Error
          ? event.reason.message
          : String(event.reason ?? "Unknown rejection")
      logAppEvent({
        level: "error",
        source: "Promise",
        message: reason,
      })
    }
    window.addEventListener("error", onError)
    window.addEventListener("unhandledrejection", onRejection)
    return () => {
      window.removeEventListener("error", onError)
      window.removeEventListener("unhandledrejection", onRejection)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open])

  useEffect(() => {
    if (open && unreadErrors > 0) {
      markAppLogsRead()
    }
  }, [open, unreadErrors])

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen)
    if (nextOpen) {
      markAppLogsRead()
    }
  }

  async function handleCopyLogs() {
    try {
      await navigator.clipboard.writeText(formatAppLogsForCopy())
      toast.success("Logs copied to clipboard")
    } catch {
      toast.error("Failed to copy logs")
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => handleOpenChange(true)}
        title="View Activity & Error Logs"
        className={cn(
          "relative h-7 gap-1 rounded-full px-2.5 text-[11px] font-medium",
          unreadErrors > 0 && "border-destructive/60 text-destructive hover:text-destructive"
        )}
      >
        <ScrollTextIcon className="h-3 w-3" />
        <span className="hidden sm:inline">Logs</span>
        {unreadErrors > 0 && (
          <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 font-mono text-[10px] font-semibold text-destructive-foreground">
            {unreadErrors > 99 ? "99+" : unreadErrors}
          </span>
        )}
      </Button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Activity and Error Logs"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
            onClick={() => setOpen(false)}
          >
          <div
            className="flex max-h-[82vh] w-full max-w-2xl flex-col gap-3 rounded-xl border bg-background p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <ScrollTextIcon className="h-4 w-4" />
                  Activity &amp; Error Logs
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Diagnostic log for generate, API, cutout, enhance, and export events. API keys are automatically masked.
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setOpen(false)}
                className="h-7 w-7 shrink-0"
                title="Close"
              >
                <XIcon className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs text-muted-foreground">
                {entries.length} {entries.length === 1 ? "entry" : "entries"}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={entries.length === 0}
                  onClick={() => void handleCopyLogs()}
                  className="h-7 gap-1.5 px-2.5 text-xs"
                >
                  <CopyIcon className="h-3.5 w-3.5" />
                  Copy Logs
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={entries.length === 0}
                  onClick={clearAppLogs}
                  className="h-7 gap-1.5 px-2.5 text-xs"
                >
                  <Trash2Icon className="h-3.5 w-3.5" />
                  Clear
                </Button>
              </div>
            </div>

            <div className="min-h-[240px] flex-1 overflow-y-auto rounded-lg border bg-muted/20 p-2 font-mono text-xs">
              {entries.length === 0 ? (
                <div className="flex h-full min-h-[200px] items-center justify-center text-muted-foreground">
                  No logs yet. Run a generation to record activity.
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {entries.map((entry) => (
                    <div
                      key={entry.id}
                      className={cn(
                        "rounded-md border px-2.5 py-2 select-text",
                        entry.level === "error"
                          ? "border-destructive/40 bg-destructive/10 text-destructive"
                          : entry.level === "warn"
                            ? "border-amber-500/40 bg-amber-500/10 text-amber-400"
                            : "border-border/60 bg-background/60 text-foreground"
                      )}
                    >
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="opacity-70">{entry.timestamp}</span>
                        <span className="rounded bg-background/70 px-1.5 py-0.5 font-semibold uppercase">
                          {entry.level}
                        </span>
                        <span className="font-semibold">[{entry.source}]</span>
                      </div>
                      <p className="mt-1 break-words whitespace-pre-wrap text-xs">{entry.message}</p>
                      {entry.details && (
                        <pre className="mt-1 overflow-x-auto rounded bg-background/50 p-1.5 text-[11px] opacity-85 whitespace-pre-wrap break-all">
                          {entry.details}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>,
          document.body
        )}
    </>
  )
}
