"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import {
  getRemoteWorkerConfig,
  isTauriRuntime,
  setRemoteWorkerConfig,
  tauriWorkerGetStatus,
  tauriWorkerSetConfig,
  tauriWorkerTestRemote,
  type RemoteHealthInfo,
  type RemoteWorkerClientConfig,
  type WorkerStatus,
} from "@/lib/tauri-bridge"
import { CheckIcon, CopyIcon, LaptopIcon, PauseIcon, PlayIcon, ServerIcon, WifiIcon } from "lucide-react"

export function LanWorkerPanel() {
  const [isTauri] = useState(() => isTauriRuntime())
  const [clientCfg, setClientCfg] = useState<RemoteWorkerClientConfig>(() =>
    getRemoteWorkerConfig()
  )
  const [hostStatus, setHostStatus] = useState<WorkerStatus | null>(null)
  const [hostPinDraft, setHostPinDraft] = useState("1234")
  const [hostPortDraft, setHostPortDraft] = useState("8787")
  const [hostBusy, setHostBusy] = useState(false)
  const [hostError, setHostError] = useState<string | null>(null)
  const [copiedUrl, setCopiedUrl] = useState(false)

  const [testingRemote, setTestingRemote] = useState(false)
  const [remoteHealth, setRemoteHealth] = useState<RemoteHealthInfo | null>(null)
  const [remoteError, setRemoteError] = useState<string | null>(null)

  useEffect(() => {
    if (!isTauri) return
    let active = true
    const poll = () => {
      void tauriWorkerGetStatus()
        .then((s) => {
          if (!active || !s) return
          setHostStatus(s)
          setHostPinDraft((prev) => (prev === "1234" && s.pin !== "1234" ? s.pin : prev))
          setHostPortDraft(String(s.port))
        })
        .catch(() => {
          // ignore
        })
    }
    const initTimer = window.setTimeout(poll, 0)
    const timer = window.setInterval(poll, 3000)
    return () => {
      active = false
      window.clearTimeout(initTimer)
      window.clearInterval(timer)
    }
  }, [isTauri])

  if (!isTauri) return null

  const updateClientCfg = (patch: Partial<RemoteWorkerClientConfig>) => {
    setClientCfg((prev) => {
      const next = { ...prev, ...patch }
      setRemoteWorkerConfig(next)
      return next
    })
    setRemoteHealth(null)
    setRemoteError(null)
  }

  const applyHostConfig = async (enabled: boolean, paused: boolean) => {
    setHostBusy(true)
    setHostError(null)
    try {
      const port = Number.parseInt(hostPortDraft, 10) || 8787
      const pin = hostPinDraft.trim() || "1234"
      const next = await tauriWorkerSetConfig({
        enabled,
        paused,
        port,
        pin,
      })
      if (next) setHostStatus(next)
    } catch (err) {
      setHostError(err instanceof Error ? err.message : String(err))
    } finally {
      setHostBusy(false)
    }
  }

  const handleTestRemote = async () => {
    setTestingRemote(true)
    setRemoteHealth(null)
    setRemoteError(null)
    try {
      const info = await tauriWorkerTestRemote(clientCfg.url, clientCfg.pin)
      setRemoteHealth(info)
    } catch (err) {
      setRemoteError(err instanceof Error ? err.message : String(err))
    } finally {
      setTestingRemote(false)
    }
  }

  const handleCopyUrl = async () => {
    if (!hostStatus?.lanUrl) return
    try {
      await navigator.clipboard.writeText(hostStatus.lanUrl)
      setCopiedUrl(true)
      window.setTimeout(() => setCopiedUrl(false), 1500)
    } catch {
      // ignore
    }
  }

  return (
    <div className="mt-3 space-y-3 border-t border-border/70 pt-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <WifiIcon className="size-3.5 text-primary" />
          <span>LAN Worker (2-Device Mode)</span>
        </div>
        <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
          v1
        </span>
      </div>

      {/* Client Processing Mode */}
      <div className="space-y-2 rounded-md border border-border/70 bg-secondary/20 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <LaptopIcon className="size-3.5" />
            <span>Processing Mode</span>
          </div>
          <div className="inline-flex rounded-md border border-border bg-background p-0.5">
            <button
              type="button"
              onClick={() => updateClientCfg({ mode: "local" })}
              className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                clientCfg.mode === "local"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Local
            </button>
            <button
              type="button"
              onClick={() => updateClientCfg({ mode: "remote" })}
              className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                clientCfg.mode === "remote"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Remote
            </button>
          </div>
        </div>

        {clientCfg.mode === "remote" ? (
          <div className="space-y-2 pt-1">
            <div className="grid grid-cols-[1fr_80px] gap-1.5">
              <Input
                placeholder="http://192.168.1.10:8787"
                className="studio-control h-8 rounded-md font-mono text-[11px]"
                value={clientCfg.url}
                onChange={(e) => updateClientCfg({ url: e.target.value })}
              />
              <Input
                placeholder="PIN"
                className="studio-control h-8 rounded-md font-mono text-[11px]"
                value={clientCfg.pin}
                onChange={(e) => updateClientCfg({ pin: e.target.value })}
              />
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2.5 text-[11px]"
                disabled={testingRemote || !clientCfg.url.trim()}
                onClick={() => void handleTestRemote()}
              >
                {testingRemote ? "Testing..." : "Test Connection"}
              </Button>
              {remoteHealth ? (
                <span className="truncate text-[11px] text-emerald-400">
                  Connected: {remoteHealth.hostName}
                  {remoteHealth.paused ? " (Paused)" : ""}
                </span>
              ) : remoteError ? (
                <span className="truncate text-[11px] text-destructive" title={remoteError}>
                  {remoteError}
                </span>
              ) : (
                <span className="text-[10px] text-muted-foreground">
                  Cutout, Smart Select & Upscale via Host
                </span>
              )}
            </div>
          </div>
        ) : (
          <p className="text-[10px] text-muted-foreground">
            Semua proses AI lokal berjalan di perangkat ini.
          </p>
        )}
      </div>

      {/* Host Worker Mode (only shown when Processing Mode is Local) */}
      {clientCfg.mode === "local" ? (
      <div className="space-y-2 rounded-md border border-border/70 bg-secondary/20 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <ServerIcon className="size-3.5" />
            <span>Host LAN Worker (PC Ini)</span>
          </div>
          <Switch
            checked={Boolean(hostStatus?.enabled)}
            disabled={hostBusy}
            onCheckedChange={(checked) =>
              void applyHostConfig(checked, Boolean(hostStatus?.paused))
            }
          />
        </div>

        <div className="grid grid-cols-[1fr_80px] gap-1.5">
          <Input
            placeholder="PIN (min 4)"
            className="studio-control h-8 rounded-md font-mono text-[11px]"
            value={hostPinDraft}
            disabled={Boolean(hostStatus?.enabled)}
            onChange={(e) => setHostPinDraft(e.target.value)}
          />
          <Input
            placeholder="Port"
            className="studio-control h-8 rounded-md font-mono text-[11px]"
            value={hostPortDraft}
            disabled={Boolean(hostStatus?.enabled)}
            onChange={(e) => setHostPortDraft(e.target.value)}
          />
        </div>

        {hostStatus?.enabled ? (
          <div className="space-y-1.5 pt-0.5">
            <div className="flex items-center justify-between gap-1.5 rounded border border-border/60 bg-background/60 px-2 py-1">
              <span className="truncate font-mono text-[11px] text-foreground">
                {hostStatus.lanUrl}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
                title="Copy Host URL"
              >
                {copiedUrl ? (
                  <CheckIcon className="size-3.5 text-emerald-400" />
                ) : (
                  <CopyIcon className="size-3.5" />
                )}
              </button>
            </div>
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-muted-foreground">
                Active: {hostStatus.activeJobs} · Done: {hostStatus.completedJobs}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-6 gap-1 px-2 text-[10px]"
                disabled={hostBusy}
                onClick={() =>
                  void applyHostConfig(true, !hostStatus.paused)
                }
              >
                {hostStatus.paused ? (
                  <>
                    <PlayIcon className="size-3" /> Resume
                  </>
                ) : (
                  <>
                    <PauseIcon className="size-3" /> Pause
                  </>
                )}
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-[10px] text-muted-foreground">
            Aktifkan di PC kuat agar laptop bisa menumpang proses Cutout/SAM2/Upscale via LAN.
          </p>
        )}

        {hostError ? (
          <p className="text-[11px] text-destructive">{hostError}</p>
        ) : null}
      </div>
      ) : null}
    </div>
  )
}
