const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { spawn, spawnSync } = require("node:child_process");

const AUDIO_EXTENSIONS = ["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus", "aif", "aiff", "caf"];
const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "tif", "tiff", "bmp"];

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 900,
    minWidth: 900,
    minHeight: 700,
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
    filters: [{ name: "Изображения", extensions: IMAGE_EXTENSIONS }]
  });
  return result.canceled ? [] : result.filePaths;
});

async function selectAudioFiles(title) {
  const result = await dialog.showOpenDialog(mainWindow, {
    title,
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "Аудиофайлы", extensions: AUDIO_EXTENSIONS }]
  });
  return result.canceled ? [] : result.filePaths;
}

ipcMain.handle("select-voice", () => selectAudioFiles("Выберите файлы голоса"));
ipcMain.handle("select-music", () => selectAudioFiles("Выберите музыкальные файлы"));

function isJpegXlFile(filePath) {
  if (path.extname(filePath).toLowerCase() === ".jxl") return true;
  let descriptor;
  try {
    descriptor = fs.openSync(filePath, "r");
    const header = Buffer.alloc(12);
    const bytesRead = fs.readSync(descriptor, header, 0, header.length, 0);
    if (bytesRead < 2) return false;

    // JPEG XL codestream, container signature, or ISO-BMFF ftyp brand.
    const rawCodestream = header[0] === 0xff && header[1] === 0x0a;
    const container = bytesRead >= 8 && header.toString("ascii", 4, 8) === "JXL ";
    const isoBmff = bytesRead >= 12 &&
      header.toString("ascii", 4, 8) === "ftyp" &&
      header.toString("ascii", 8, 12).startsWith("jxl");
    return rawCodestream || container || isoBmff;
  } catch {
    return false;
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
  }
}

function supportsJpegXl(ffmpegPath) {
  try {
    const result = spawnSync(ffmpegPath, ["-hide_banner", "-decoders"], {
      encoding: "utf8",
      timeout: 10000,
      maxBuffer: 4 * 1024 * 1024
    });
    return !result.error &&
      result.status === 0 &&
      ((result.stdout || "") + (result.stderr || "")).toLowerCase().includes("jpegxl");
  } catch {
    return false;
  }
}

function locateFfmpeg(requiresJpegXl = false) {
  const bundled = app.isPackaged
    ? path.join(process.resourcesPath, "ffmpeg")
    : require("ffmpeg-static");
  const candidates = [
    bundled,
    "/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg",
    "/usr/local/opt/ffmpeg-full/bin/ffmpeg",
    "/opt/homebrew/bin/ffmpeg",
    "/usr/local/bin/ffmpeg"
  ].filter((candidate, index, all) =>
    candidate && fs.existsSync(candidate) && all.indexOf(candidate) === index
  );

  if (requiresJpegXl) {
    return candidates.find((candidate) => supportsJpegXl(candidate)) || null;
  }
  return candidates[0] || null;
}

function validateAudioFiles(files, label) {
  if (!Array.isArray(files)) throw new Error(`Список файлов «${label}» задан неверно.`);
  for (const filePath of files) {
    if (typeof filePath !== "string" || !AUDIO_EXTENSIONS.includes(path.extname(filePath).slice(1).toLowerCase())) {
      throw new Error(`В разделе «${label}» есть файл неподдерживаемого формата.`);
    }
    try {
      if (!fs.statSync(filePath).isFile()) throw new Error();
    } catch {
      throw new Error(`Не удалось найти аудиофайл: ${path.basename(filePath)}`);
    }
  }
}

ipcMain.handle("export-video", async (_event, options) => {
  const { images, secondsPerPhoto, format } = options || {};
  const voiceFiles = options?.voiceFiles ?? [];
  const musicFiles = options?.musicFiles ?? [];
  const musicMode = options?.musicMode === "overlay" ? "overlay" : "sequence";

  if (!Array.isArray(images) || images.length === 0) {
    throw new Error("Сначала добавьте хотя бы одну фотографию.");
  }
  if (images.some((filePath) => typeof filePath !== "string" || !fs.existsSync(filePath))) {
    throw new Error("Одна или несколько фотографий больше не доступны. Добавьте их заново.");
  }
  if (!Number.isFinite(secondsPerPhoto) || secondsPerPhoto < 1 || secondsPerPhoto > 60) {
    throw new Error("Длительность показа фото должна быть от 1 до 60 секунд.");
  }
  validateAudioFiles(voiceFiles, "Голос");
  validateAudioFiles(musicFiles, "Музыка");

  const jpegXlImage = images.find(isJpegXlFile);
  const ffmpeg = locateFfmpeg(Boolean(jpegXlImage));
  if (!ffmpeg && jpegXlImage) {
    throw new Error(
      `Фото «${path.basename(jpegXlImage)}» сохранено в формате JPEG XL, а доступная версия FFmpeg не умеет его декодировать. Установите FFmpeg с поддержкой JPEG XL через Homebrew (brew install ffmpeg) или сохраните это фото как JPEG/PNG и добавьте его снова.`
    );
  }
  if (!ffmpeg) throw new Error("Не найден модуль обработки видео FFmpeg. Переустановите приложение AMMI.");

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
  for (const audioPath of [...voiceFiles, ...musicFiles]) {
    args.push("-vn", "-i", audioPath);
  }

  const filters = images.map((_, index) =>
    `[${index}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=30,format=yuv420p[v${index}]`
  );
  filters.push(images.map((_, index) => `[v${index}]`).join("") + `concat=n=${images.length}:v=1:a=0[outv]`);

  const voiceStart = images.length;
  const musicStart = voiceStart + voiceFiles.length;

  if (voiceFiles.length) {
    voiceFiles.forEach((_, index) => {
      const inputIndex = voiceStart + index;
      filters.push(`[${inputIndex}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS[voice${index}]`);
    });
    if (voiceFiles.length === 1) {
      filters.push("[voice0]anull[voice]");
    } else {
      filters.push(voiceFiles.map((_, index) => `[voice${index}]`).join("") +
        `concat=n=${voiceFiles.length}:v=0:a=1[voice]`);
    }
  }

  if (musicFiles.length) {
    musicFiles.forEach((_, index) => {
      const inputIndex = musicStart + index;
      filters.push(`[${inputIndex}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS[music${index}]`);
    });
    if (musicMode === "overlay" && musicFiles.length > 1) {
      filters.push(musicFiles.map((_, index) => `[music${index}]`).join("") +
        `amix=inputs=${musicFiles.length}:duration=longest:dropout_transition=2:normalize=0[music]`);
    } else if (musicFiles.length === 1) {
      filters.push("[music0]anull[music]");
    } else {
      filters.push(musicFiles.map((_, index) => `[music${index}]`).join("") +
        `concat=n=${musicFiles.length}:v=0:a=1[music]`);
    }
  }

  if (voiceFiles.length && musicFiles.length) {
    filters.push("[music]volume=0.22[background]");
    filters.push("[voice][background]amix=inputs=2:duration=longest:dropout_transition=2:normalize=0,alimiter=limit=0.95,apad=whole_dur=" +
      totalDuration + "[outa]");
  } else if (voiceFiles.length) {
    filters.push("[voice]alimiter=limit=0.95,apad=whole_dur=" + totalDuration + "[outa]");
  } else if (musicFiles.length) {
    filters.push("[music]alimiter=limit=0.95,apad=whole_dur=" + totalDuration + "[outa]");
  }

  args.push("-filter_complex", filters.join(";"), "-map", "[outv]");
  if (voiceFiles.length || musicFiles.length) {
    args.push("-map", "[outa]", "-c:a", "aac", "-b:a", "192k");
  } else {
    args.push("-an");
  }

  args.push("-t", String(totalDuration), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
    "-pix_fmt", "yuv420p", "-r", "30", "-movflags", "+faststart", save.filePath);

  return await new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args);
    let errorText = "";
    child.stderr.on("data", (chunk) => { errorText += chunk.toString(); });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve({ canceled: false, filePath: save.filePath });
      else reject(new Error(errorText.slice(-1800) || `FFmpeg завершился с кодом ${code}`));
    });
  });
});
