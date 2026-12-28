const { app, BrowserWindow, dialog, ipcMain, shell } = require("electron")
const { spawn } = require("node:child_process")
const { existsSync, readFileSync, rmSync } = require("node:fs")
const http = require("node:http")
const net = require("node:net")
const os = require("node:os")
const path = require("node:path")

let mainWindow = null
let serverProcess = null
let isQuitting = false

const PREFERRED_PORT = 45832

function tryPort(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on("error", reject)
    server.listen(port, "127.0.0.1", () => {
      const address = server.address()
      const resolved = typeof address === "object" && address ? address.port : port
      server.close((err) => (err ? reject(err) : resolve(resolved)))
    })
  })
}

async function getFreePort() {
  try {
    return await tryPort(PREFERRED_PORT)
  } catch {
    return await tryPort(0)
  }
}

function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now()
  return new Promise((resolve, reject) => {
    const check = () => {
      if (isQuitting) return reject(new Error("App is quitting"))
      const req = http.get(url, (res) => {
        res.resume()
        resolve()
      })
      req.on("error", () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error("Timed out waiting for local FCI Studio server."))
          return
        }
        setTimeout(check, 200)
      })
      req.setTimeout(1500, () => {
        req.destroy(new Error("Request timeout"))
      })
    }
    check()
  })
}

function resolveStandaloneDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "standalone")
  }
  return path.join(__dirname, "..", ".next", "standalone")
}

function stopServer() {
  if (!serverProcess || serverProcess.killed) return
  try {
    serverProcess.kill()
  } catch {
    // ignore
  }
  serverProcess = null
}

async function startApp() {
  const standaloneDir = resolveStandaloneDir()
  const serverEntry = path.join(standaloneDir, "server.js")
  const port = await getFreePort()
  const baseUrl = `http://127.0.0.1:${port}`

  const totalRamGb = os.totalmem() / (1024 * 1024 * 1024)
  const nodeHeapMb = totalRamGb <= 5.5 ? 768 : totalRamGb <= 10.5 ? 1024 : 1536

  serverProcess = spawn(process.execPath, [serverEntry], {
    cwd: standaloneDir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "production",
      NODE_OPTIONS: `--max-old-space-size=${nodeHeapMb}`,
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      FCI_MODELS_DIR: app.isPackaged
        ? path.join(process.resourcesPath, "models")
        : path.join(__dirname, "..", "tools", "birefnet"),
      FCI_UPSCAYL_DIR: app.isPackaged
        ? path.join(process.resourcesPath, "upscayl-ncnn")
        : path.join(__dirname, "..", "tools", "upscayl-ncnn"),
    },
    stdio: ["ignore", "ignore", "pipe"],
    windowsHide: true,
  })

  if (serverProcess.pid) {
    try {
      os.setPriority(serverProcess.pid, os.constants.priority.PRIORITY_BELOW_NORMAL)
    } catch {
      // ignore priority adjustment failures
    }
  }

  let stderrLog = ""
  serverProcess.stderr?.on("data", (chunk) => {
    stderrLog = (stderrLog + chunk.toString()).slice(-2000)
  })

  serverProcess.on("exit", (code) => {
    if (!isQuitting && code !== 0 && code !== null) {
      dialog.showErrorBox(
        "FCI Studio Server Error",
        `Local server exited with code ${code}.\n\n${stderrLog}`
      )
      app.quit()
    }
  })

  await waitForServer(baseUrl)

  const iconPath = path.join(__dirname, "..", "src", "app", "favicon.ico")
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: "FCI Studio",
    icon: iconPath,
    backgroundColor: "#09090b",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      shell.openExternal(url)
    }
    return { action: "deny" }
  })

  await mainWindow.loadURL(baseUrl)
  mainWindow.on("closed", () => {
    mainWindow = null
  })
}

let updaterState = {
  status: "idle",
  version: null,
  releaseNotes: null,
  percent: 0,
  message: null,
}
let updaterInitialized = false
let updaterOpInFlight = null

function formatReleaseNotes(raw) {
  if (!raw) return null
  const text = Array.isArray(raw)
    ? raw.map((item) => (typeof item === "string" ? item : item?.note || "")).join("\n\n")
    : String(raw)
  const cleaned = text
    .replace(/<\/?(?:br|p|div|li|ul|ol|h[1-6])[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
  return cleaned || null
}

function setUpdaterState(patch) {
  updaterState = { ...updaterState, ...patch }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("fci-updater:state", updaterState)
  }
}

function handleUpdaterError(err) {
  const raw = err instanceof Error ? err.message : String(err)
  // If a release is still being uploaded (latest.yml not yet published -> 404),
  // treat it cleanly as up-to-date instead of showing a raw HTTP stack trace.
  if (/Cannot find latest\.yml|HttpError:\s*404|statusCode.*404/i.test(raw)) {
    setUpdaterState({ status: "up-to-date", percent: 0, message: null })
    return
  }
  const cleanLine = raw
    .split(/\r?\n/)[0]
    .replace(/\s+Headers:\s*\{[\s\S]*$/, "")
    .slice(0, 160)
    .trim()
  setUpdaterState({
    status: "error",
    percent: 0,
    message: cleanLine || "Gagal memeriksa update. Coba lagi nanti.",
  })
}

function getAutoUpdaterIfConfigured() {
  if (!app.isPackaged) return null
  const updateConfigPath = path.join(process.resourcesPath, "app-update.yml")
  if (!existsSync(updateConfigPath)) return null

  const { autoUpdater } = require("electron-updater")
  if (!updaterInitialized) {
    updaterInitialized = true
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = false

    autoUpdater.on("checking-for-update", () => {
      setUpdaterState({ status: "checking", percent: 0, message: null })
    })
    autoUpdater.on("update-available", (info) => {
      setUpdaterState({
        status: "available",
        version: info?.version ?? null,
        releaseNotes: formatReleaseNotes(info?.releaseNotes),
        percent: 0,
        message: null,
      })
    })
    autoUpdater.on("download-progress", (progress) => {
      setUpdaterState({
        status: "downloading",
        percent: Number(progress?.percent ?? 0),
        message: null,
      })
    })
    autoUpdater.on("update-downloaded", (info) => {
      setUpdaterState({
        status: "downloaded",
        version: info?.version ?? updaterState.version,
        releaseNotes: formatReleaseNotes(info?.releaseNotes) ?? updaterState.releaseNotes,
        percent: 100,
        message: null,
      })
    })
    autoUpdater.on("update-not-available", () => {
      setUpdaterState({ status: "up-to-date", percent: 0, message: null })
    })
    autoUpdater.on("error", (err) => {
      handleUpdaterError(err)
    })
  }
  return autoUpdater
}

function registerUpdaterIpc() {
  ipcMain.handle("fci-updater:get-state", () => updaterState)

  ipcMain.handle("fci-updater:check", async () => {
    const autoUpdater = getAutoUpdaterIfConfigured()
    if (!autoUpdater) {
      return {
        status: "unconfigured",
        version: null,
        percent: 0,
        message: "Auto-update belum aktif (repo GitHub publish belum dikonfigurasi).",
      }
    }
    if (updaterOpInFlight) return updaterOpInFlight
    updaterOpInFlight = (async () => {
      try {
        setUpdaterState({ status: "checking", percent: 0, message: null })
        await autoUpdater.checkForUpdates()
      } catch (err) {
        handleUpdaterError(err)
      } finally {
        updaterOpInFlight = null
      }
      return updaterState
    })()
    return updaterOpInFlight
  })

  ipcMain.handle("fci-updater:download", async () => {
    if (updaterState.status !== "available") return updaterState
    const autoUpdater = getAutoUpdaterIfConfigured()
    if (!autoUpdater) return updaterState
    if (updaterOpInFlight) return updaterOpInFlight
    const previousVersion = updaterState.version
    updaterOpInFlight = (async () => {
      try {
        setUpdaterState({ status: "checking", percent: 0, message: null })
        await autoUpdater.checkForUpdates()
        if (updaterState.status !== "available") return updaterState
        if (previousVersion && updaterState.version && updaterState.version !== previousVersion) {
          return updaterState
        }
        setUpdaterState({ status: "downloading", percent: 0, message: null })
        await autoUpdater.downloadUpdate()
      } catch (err) {
        handleUpdaterError(err)
      } finally {
        updaterOpInFlight = null
      }
      return updaterState
    })()
    return updaterOpInFlight
  })

  ipcMain.handle("fci-updater:install", () => {
    if (updaterState.status !== "downloaded") return
    const autoUpdater = getAutoUpdaterIfConfigured()
    if (!autoUpdater) return
    isQuitting = true
    stopServer()
    autoUpdater.quitAndInstall(false, true)
  })
}

function cleanupAppliedPendingUpdate() {
  if (!app.isPackaged || !process.env.LOCALAPPDATA) return
  try {
    const pendingDir = path.join(process.env.LOCALAPPDATA, "fci-studio-updater", "pending")
    const infoPath = path.join(pendingDir, "update-info.json")
    if (!existsSync(infoPath)) return
    const info = JSON.parse(readFileSync(infoPath, "utf8"))
    const currentVersion = app.getVersion()
    if (typeof info?.fileName === "string" && info.fileName.includes(currentVersion)) {
      rmSync(pendingDir, { recursive: true, force: true })
    }
  } catch {
    // ignore cleanup errors
  }
}

function initAutoUpdater() {
  const autoUpdater = getAutoUpdaterIfConfigured()
  if (!autoUpdater) return
  autoUpdater.checkForUpdates().catch((err) => {
    console.warn("Update check skipped:", err instanceof Error ? err.message : String(err))
  })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.commandLine.appendSwitch("disk-cache-size", String(128 * 1024 * 1024))
  app.commandLine.appendSwitch("media-cache-size", String(64 * 1024 * 1024))
  app.commandLine.appendSwitch("js-flags", "--max-old-space-size=1024")

  app.whenReady().then(() => {
    cleanupAppliedPendingUpdate()
    registerUpdaterIpc()
    startApp()
      .then(() => {
        initAutoUpdater()
      })
      .catch((err) => {
        dialog.showErrorBox(
          "Failed to start FCI Studio",
          err instanceof Error ? err.message : String(err)
        )
        stopServer()
        app.quit()
      })
  })

  app.on("before-quit", () => {
    isQuitting = true
    stopServer()
  })

  app.on("window-all-closed", () => {
    isQuitting = true
    stopServer()
    app.quit()
  })
}
