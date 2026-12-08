const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("ammi", {
  selectImages: () => ipcRenderer.invoke("select-images"),
  selectVideos: () => ipcRenderer.invoke("select-videos"),
  analyzeVideos: (files) => ipcRenderer.invoke("analyze-videos", files),
  buildMontagePlan: (analyses) => ipcRenderer.invoke("build-montage-plan", analyses),
  renderMontage: (analyses, format) => ipcRenderer.invoke("render-montage", { analyses, format }),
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
