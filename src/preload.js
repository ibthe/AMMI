const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("ammi", {
  selectImages: () => ipcRenderer.invoke("select-images"),
  selectVoice: () => ipcRenderer.invoke("select-voice"),
  selectMusic: () => ipcRenderer.invoke("select-music"),
  exportVideo: (options) => ipcRenderer.invoke("export-video", options),
  onExportProgress: (callback) => {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on("export-progress", listener);
    return () => ipcRenderer.removeListener("export-progress", listener);
  }
});
