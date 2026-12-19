const { contextBridge, ipcRenderer } = require("electron")

contextBridge.exposeInMainWorld("fciUpdater", {
  getState: () => ipcRenderer.invoke("fci-updater:get-state"),
  check: () => ipcRenderer.invoke("fci-updater:check"),
  download: () => ipcRenderer.invoke("fci-updater:download"),
  install: () => ipcRenderer.invoke("fci-updater:install"),
  onStateChange: (callback) => {
    const listener = (_event, state) => callback(state)
    ipcRenderer.on("fci-updater:state", listener)
    return () => {
      ipcRenderer.removeListener("fci-updater:state", listener)
    }
  },
})
