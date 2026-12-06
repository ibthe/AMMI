const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { spawn } = require("node:child_process");

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 900,
    minHeight: 650,
    backgroundColor: "#10131b",
    title: "AMMI",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.loadFile(path.join(__dirname, "index.html"));
}

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

ipcMain.handle("select-images", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Выберите фотографии",
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "Images", extensions: ["jpg", "jpeg", "png", "webp", "tif", "tiff", "bmp"] }]
  });
  return result.canceled ? [] : result.filePaths;
});

ipcMain.handle("select-audio", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Выберите аудиофайл",
    properties: ["openFile"],
    filters: [{ name: "Audio", extensions: ["mp3", "m4a", "aac", "wav", "flac", "ogg"] }]
  });
  return result.canceled || !result.filePaths[0] ? null : result.filePaths[0];
});

function locateFfmpeg() {
  const bundled = app.isPackaged
    ? path.join(process.resourcesPath, "ffmpeg")
    : require("ffmpeg-static");
  const candidates = [bundled, "/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"];
  return candidates.find((candidate) => candidate && fs.existsSync(candidate));
}

ipcMain.handle("export-video", async (_event, options) => {
  const { images, audio, secondsPerPhoto, format } = options || {};
  if (!Array.isArray(images) || images.length === 0) {
    throw new Error("Сначала добавьте хотя бы одну фотографию.");
  }
  if (!Number.isFinite(secondsPerPhoto) || secondsPerPhoto < 1 || secondsPerPhoto > 60) {
    throw new Error("Длительность показа фото должна быть от 1 до 60 секунд.");
  }

  const ffmpeg = locateFfmpeg();
  if (!ffmpeg) throw new Error("Не найден встроенный модуль обработки видео FFmpeg. Переустановите приложение AMMI.");

  const save = await dialog.showSaveDialog(mainWindow, {
    title: "Сохранить видео",
    defaultPath: path.join(app.getPath("videos"), "AMMI-video.mp4"),
    filters: [{ name: "Видео MP4", extensions: ["mp4"] }]
  });
  if (save.canceled || !save.filePath) return { canceled: true };

  const portrait = format === "9:16";
  const width = portrait ? 1080 : 1920;
  const height = portrait ? 1920 : 1080;
  const totalDuration = images.length * secondsPerPhoto;
  const args = ["-y", "-hide_banner"];

  for (const imagePath of images) {
    args.push("-loop", "1", "-framerate", "30", "-t", String(secondsPerPhoto), "-i", imagePath);
  }
  if (audio) args.push("-i", audio);

  const filters = images.map((_, index) =>
    `[${index}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=30,format=yuv420p[v${index}]`
  );
  filters.push(images.map((_, index) => `[v${index}]`).join("") + `concat=n=${images.length}:v=1:a=0[outv]`);
  args.push("-filter_complex", filters.join(";"), "-map", "[outv]");

  if (audio) {
    args.push("-map", `${images.length}:a:0`, "-af", "apad", "-t", String(totalDuration), "-c:a", "aac", "-b:a", "192k");
  } else {
    args.push("-an", "-t", String(totalDuration));
  }
  args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", "30", "-movflags", "+faststart", save.filePath);

  return await new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args);
    let errorText = "";
    child.stderr.on("data", (chunk) => { errorText += chunk.toString(); });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve({ canceled: false, filePath: save.filePath });
      else reject(new Error(errorText.slice(-1800) || `FFmpeg exited with code ${code}`));
    });
  });
});
