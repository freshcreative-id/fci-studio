export type AppLogLevel = "info" | "warn" | "error"

export type AppLogEntry = {
  id: number
  timestamp: string
  level: AppLogLevel
  source: string
  message: string
  details?: string
}

const MAX_LOG_ENTRIES = 120

let nextLogId = 1
let entries: AppLogEntry[] = []
let unreadErrors = 0
const listeners = new Set<() => void>()

let snapshot: { entries: AppLogEntry[]; unreadErrors: number } = {
  entries,
  unreadErrors,
}

function emit() {
  snapshot = { entries, unreadErrors }
  for (const listener of listeners) {
    listener()
  }
}

function formatTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/**
 * Masks an API key so logs can show whether it's configured/valid-looking without ever leaking secrets.
 */
export function maskApiKey(key: string): string {
  const trimmed = key.trim()
  if (!trimmed) return "empty"
  if (trimmed.length <= 8) return `set (${trimmed.length} chars)`
  return `${trimmed.slice(0, 5)}...${trimmed.slice(-4)} (${trimmed.length} chars)`
}

export function logAppEvent({
  level,
  source,
  message,
  details,
}: {
  level: AppLogLevel
  source: string
  message: string
  details?: string
}): void {
  const entry: AppLogEntry = {
    id: nextLogId++,
    timestamp: formatTime(new Date()),
    level,
    source,
    message,
    details,
  }
  entries = [entry, ...entries].slice(0, MAX_LOG_ENTRIES)
  if (level === "error") {
    unreadErrors += 1
  }
  emit()
}

export function clearAppLogs(): void {
  entries = []
  unreadErrors = 0
  emit()
}

export function markAppLogsRead(): void {
  if (unreadErrors === 0) return
  unreadErrors = 0
  emit()
}

export function subscribeAppLogs(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getAppLogsSnapshot(): { entries: AppLogEntry[]; unreadErrors: number } {
  return snapshot
}

export function formatAppLogsForCopy(): string {
  if (entries.length === 0) return "(No logs recorded)"
  return [...entries]
    .reverse()
    .map((e) => {
      const header = `[${e.timestamp}] [${e.level.toUpperCase()}] [${e.source}] ${e.message}`
      return e.details ? `${header}\n  ${e.details.replace(/\n/g, "\n  ")}` : header
    })
    .join("\n")
}
