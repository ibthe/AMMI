const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("ammi", {
  selectImages: () => ipcRenderer.invoke("select-images"),
  selectAudio: () => ipcRenderer.invoke("select-audio"),
  exportVideo: (options) => ipcRenderer.invoke("export-video", options)
});
