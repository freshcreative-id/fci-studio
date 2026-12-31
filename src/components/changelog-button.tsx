"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { HelpCircle, Sparkles, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { FULL_CHANGELOG } from "@/lib/changelog"
import { isTauriRuntime } from "@/lib/tauri-bridge"
import packageJson from "../../package.json"

interface RemoteRelease {
  version: string
  notes: string
}

export function ChangelogButton() {
  const [open, setOpen] = useState(false)
  const [remoteRelease, setRemoteRelease] = useState<RemoteRelease | null>(null)

  useEffect(() => {
    const bridge = typeof window !== "undefined" ? window.fciUpdater : undefined
    if (!bridge && !isTauriRuntime()) return

    let active = true
    const syncRemote = (state: {
      status?: string
      version: string | null
      releaseNotes?: string | null
    }) => {
      if (!active) return
      if (!state?.version || state.status === "up-to-date" || state.status === "idle") {
        setRemoteRelease(null)
        return
      }
      const alreadyListed = FULL_CHANGELOG.some((entry) => entry.version === state.version)
      if (alreadyListed) {
        setRemoteRelease(null)
        return
      }
      const rawNotes = state.releaseNotes || ""
      const plainNotes = rawNotes
        .replace(/<\/?(?:br|p|div|li|ul|ol|h[1-6])[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
      setRemoteRelease({
        version: state.version,
        notes: plainNotes || `Update v${state.version} tersedia di GitHub.`,
      })
    }

    if (bridge) {
      bridge.getState().then(syncRemote).catch(() => {})
      const unsubscribe = bridge.onStateChange(syncRemote)
      return () => {
        active = false
        unsubscribe()
      }
    }

    if (isTauriRuntime()) {
      void import("@tauri-apps/api/core")
        .then(({ invoke }) =>
          invoke<{ version: string | null; releaseNotes?: string | null }>("updater_get_state")
        )
        .then(syncRemote)
        .catch(() => {})
    }
    return () => {
      active = false
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Full Changelog"
        title="Changelog (riwayat update lengkap)"
        className="inline-flex h-5 w-5 items-center justify-center rounded-full border bg-muted/40 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="FCI Studio Changelog"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
            onClick={() => setOpen(false)}
          >
            <div
              className="flex max-h-[82vh] w-full max-w-lg flex-col rounded-xl border bg-card shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-8 items-center justify-center rounded-lg bg-primary/15 text-primary">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">
                      FCI Studio Changelog
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      Riwayat update dari versi awal hingga v{packageJson.version}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                {remoteRelease && (
                  <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3.5">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-emerald-600 px-2 py-0.5 font-mono text-[10px] font-semibold text-white">
                        v{remoteRelease.version}
                      </span>
                      <span className="text-xs font-semibold text-emerald-400">
                        Update Terbaru Tersedia
                      </span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-xs text-foreground/90">
                      {remoteRelease.notes}
                    </p>
                  </div>
                )}

                {FULL_CHANGELOG.map((entry) => {
                  const isCurrent = entry.version === packageJson.version
                  return (
                    <div key={entry.version} className="rounded-lg border bg-muted/25 p-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full border bg-muted/60 px-2 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                          v{entry.version}
                        </span>
                        {isCurrent && (
                          <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                            Installed
                          </span>
                        )}
                        <span className="text-xs font-semibold text-foreground">
                          {entry.title}
                        </span>
                      </div>
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                        {entry.items.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )
                })}
              </div>

              <div className="flex justify-end border-t px-5 py-3">
                <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(false)}>
                  Close
                </Button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
