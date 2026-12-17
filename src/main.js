const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { spawn } = require("node:child_process");
const { analyzeVideo } = require("./media-analysis");
const { buildEditDecisionList } = require("./automatic-montage");
const { renderVideo } = require("./video-renderer");

const AUDIO_EXTENSIONS = ["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus", "aif", "aiff", "caf"];
const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "tif", "tiff", "bmp", "jxl"];
const VIDEO_EXTENSIONS = ["mp4", "mov", "m4v", "mkv", "avi", "webm", "mpeg", "mpg", "mts", "m2ts"];

let mainWindow;

function configureHyperFramesBrowser() {
  if (!app.isPackaged) return;

  // The pinned Chrome Headless Shell is shipped outside app.asar as an app resource.
  // Set the documented HyperFrames override before loading the Producer package.
  const bundledBrowser = path.join(
    process.resourcesPath,
    "hyperframes-browser",
    "chrome-headless-shell"
  );
  if (fs.existsSync(bundledBrowser)) {
    process.env.PRODUCER_HEADLESS_SHELL_PATH = bundledBrowser;
  }
}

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
  configureHyperFramesBrowser();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

ipcMain.handle("select-videos", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Выберите исходные видеозаписи",
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "Видеофайлы", extensions: VIDEO_EXTENSIONS }]
  });
  return result.canceled ? [] : result.filePaths;
});

ipcMain.handle("analyze-videos", async (event, filePaths) => {
  if (!Array.isArray(filePaths) || filePaths.length === 0) {
    throw new Error("Сначала добавьте исходные видеозаписи.");
  }
  if (filePaths.some((filePath) => typeof filePath !== "string" || !VIDEO_EXTENSIONS.includes(path.extname(filePath).slice(1).toLowerCase()))) {
    throw new Error("В списке есть файл неподдерживаемого видеоформата.");
  }
  const ffmpeg = locateFfmpeg();
  if (!ffmpeg) throw new Error("Не найден FFmpeg. Переустановите AMMI.");
  const results = [];
  for (let index = 0; index < filePaths.length; index += 1) {
    sendExportProgress(event, {
      stage: "analysis",
      percent: Math.round((index / filePaths.length) * 100),
      currentFile: path.basename(filePaths[index]),
      currentIndex: index + 1,
      totalFiles: filePaths.length
    });
    try {
      results.push(await analyzeVideo(ffmpeg, filePaths[index], (fraction) => {
        const percent = Math.round(((index + fraction) / filePaths.length) * 100);
        sendExportProgress(event, {
          stage: "analysis",
          percent,
          currentIndex: index + 1,
          totalFiles: filePaths.length,
          currentFile: path.basename(filePaths[index])
        });
      }));
    } catch (error) {
      results.push({
        path: filePaths[index],
        name: path.basename(filePaths[index]),
        error: error.message || "Не удалось проанализировать файл."
      });
    }
  }
  sendExportProgress(event, { stage: "analysis-completed", percent: 100, totalFiles: filePaths.length });
  return results;
});

ipcMain.handle("build-montage-plan", async (_event, analyses) => {
  if (!Array.isArray(analyses) || analyses.length === 0) {
    throw new Error("Сначала выполните анализ исходных видеозаписей.");
  }
  const safeAnalyses = analyses.map((item) => {
    if (!item || typeof item.path !== "string" || !VIDEO_EXTENSIONS.includes(path.extname(item.path).slice(1).toLowerCase())) {
      throw new Error("В монтажном плане обнаружен некорректный исходный файл.");
    }
    if (!fs.existsSync(item.path)) {
      throw new Error(`Исходный файл больше недоступен: ${item.name || path.basename(item.path)}`);
    }
    return item;
  });
  return buildEditDecisionList(safeAnalyses);
});

ipcMain.handle("render-montage", async (event, payload) => {
  const analyses = payload?.analyses;
  const format = payload?.format;
  if (!Array.isArray(analyses) || analyses.length === 0) {
    throw new Error("Сначала проанализируйте исходные видеозаписи.");
  }
  const safeAnalyses = analyses.map((item) => {
    if (!item || typeof item.path !== "string" ||
        !VIDEO_EXTENSIONS.includes(path.extname(item.path).slice(1).toLowerCase())) {
      throw new Error("В монтажном плане обнаружен некорректный исходный файл.");
    }
    if (!fs.existsSync(item.path) || !fs.statSync(item.path).isFile()) {
      throw new Error(`Исходный файл больше недоступен: ${item.name || path.basename(item.path)}`);
    }
    return item;
  });

  const plan = buildEditDecisionList(safeAnalyses);
  const ffmpeg = locateFfmpeg();
  if (!ffmpeg) throw new Error("Не найден FFmpeg. Переустановите AMMI.");

  const portrait = format === "9:16";
  if (!portrait && format !== "16:9") throw new Error("Выбран неизвестный формат видео.");
  const save = await dialog.showSaveDialog(mainWindow, {
    title: "Сохранить автоматический видеомонтаж",
    defaultPath: path.join(app.getPath("videos"), "AMMI-montage.mp4"),
    filters: [{ name: "Видео MP4", extensions: ["mp4"] }]
  });
  if (save.canceled || !save.filePath) return { canceled: true };

  const startedAt = Date.now();
  sendExportProgress(event, {
    stage: "preparing",
    percent: 0,
    processedSeconds: 0,
    totalSeconds: plan.totalDurationSeconds,
    elapsedSeconds: 0,
    remainingSeconds: null,
    speed: null
  });
  try {
    const result = await renderVideo(ffmpeg, plan, format, save.filePath, (progress) => {
      sendExportProgress(event, {
        ...progress,
        elapsedSeconds: Math.max(0, (Date.now() - startedAt) / 1000)
      });
    });
    sendExportProgress(event, {
      stage: "completed",
      percent: 100,
      processedSeconds: result.totalDurationSeconds,
      totalSeconds: result.totalDurationSeconds,
      elapsedSeconds: Math.max(0, (Date.now() - startedAt) / 1000),
      remainingSeconds: 0,
      speed: null
    });
    return { canceled: false, filePath: result.filePath, totalDurationSeconds: result.totalDurationSeconds };
  } catch (error) {
    sendExportProgress(event, { stage: "error", message: error.message });
    throw error;
  }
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

function sendExportProgress(event, progress) {
  if (event?.sender && !event.sender.isDestroyed()) {
    event.sender.send("export-progress", progress);
  }
}

function parseProgressTime(value) {
  if (typeof value !== "string") return 0;
  const parts = value.split(":").map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return 0;
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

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

function locateFfmpeg() {
  const bundled = app.isPackaged
    ? path.join(process.resourcesPath, "ffmpeg")
    : require("ffmpeg-static");
  const candidates = [bundled, "/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"];
  return candidates.find((candidate) => candidate && fs.existsSync(candidate));
}

async function runImageConversion(inputPath, outputPath) {
  await new Promise((resolve, reject) => {
    const child = spawn("/usr/bin/sips", [
      "-s", "format", "png",
      inputPath,
      "--out", outputPath
    ]);
    let errorText = "";
    child.stderr.on("data", (chunk) => { errorText += chunk.toString(); });
    child.on("error", (error) => reject(new Error(
      `Не удалось запустить встроенный конвертер изображений macOS: ${error.message}`
    )));
    child.on("close", (code) => {
      if (code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0) {
        resolve();
      } else {
        reject(new Error(errorText.trim() ||
          `macOS не смогла преобразовать изображение «${path.basename(inputPath)}» в PNG.`));
      }
    });
  });
}

async function prepareImagesForExport(images) {
  const jpegXlIndexes = [];
  images.forEach((imagePath, index) => {
    if (isJpegXlFile(imagePath)) jpegXlIndexes.push(index);
  });

  if (jpegXlIndexes.length === 0) {
    return { paths: images, cleanup: () => {} };
  }

  const tempDir = fs.mkdtempSync(path.join(app.getPath("temp"), "ammi-images-"));
  try {
    const prepared = [...images];
    for (const index of jpegXlIndexes) {
      const sourcePath = images[index];
      // Stage a copy with a .jxl extension: the original may be misnamed .png/.jpg.
      const stagedPath = path.join(tempDir, `source-${index}.jxl`);
      const pngPath = path.join(tempDir, `converted-${index}.png`);
      fs.copyFileSync(sourcePath, stagedPath);
      await runImageConversion(stagedPath, pngPath);
      prepared[index] = pngPath;
    }
    return {
      paths: prepared,
      cleanup: () => fs.rmSync(tempDir, { recursive: true, force: true })
    };
  } catch (error) {
    fs.rmSync(tempDir, { recursive: true, force: true });
    throw new Error(
      `Не удалось автоматически преобразовать JPEG XL в PNG. Исходные фотографии не изменены. Подробности: ${error.message}`
    );
  }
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

ipcMain.handle("export-video", async (event, options) => {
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

  const ffmpeg = locateFfmpeg();
  if (!ffmpeg) throw new Error("Не найден модуль обработки видео FFmpeg. Переустановите приложение AMMI.");

  const save = await dialog.showSaveDialog(mainWindow, {
    title: "Сохранить видео",
    defaultPath: path.join(app.getPath("videos"), "AMMI-video.mp4"),
    filters: [{ name: "Видео MP4", extensions: ["mp4"] }]
  });
  if (save.canceled || !save.filePath) return { canceled: true };

  const exportStartedAt = Date.now();
  const totalDuration = images.length * secondsPerPhoto;
  sendExportProgress(event, {
    stage: "preparing",
    percent: 0,
    processedSeconds: 0,
    totalSeconds: totalDuration,
    elapsedSeconds: 0,
    remainingSeconds: null,
    speed: null
  });
  const preparedImages = await prepareImagesForExport(images);
  const exportImages = preparedImages.paths;

  const portrait = format === "9:16";
  const width = portrait ? 1080 : 1920;
  const height = portrait ? 1920 : 1080;
  const args = ["-y", "-hide_banner"];

  for (const imagePath of exportImages) {
    args.push("-loop", "1", "-framerate", "30", "-t", String(secondsPerPhoto), "-i", imagePath);
  }
  for (const audioPath of [...voiceFiles, ...musicFiles]) {
    args.push("-vn", "-i", audioPath);
  }

  // Slight overscan gives zoompan room to move without exposing empty edges.
  const framesPerPhoto = Math.max(1, Math.round(secondsPerPhoto * 30));
  const filters = images.map((_, index) => {
    const zoomIn = index % 2 === 0;
    const zoom = zoomIn
      ? "if(eq(on,0),1.0,min(zoom+0.00055,1.08))"
      : "if(eq(on,0),1.08,max(zoom-0.00055,1.0))";
    const panDirection = index % 4 < 2 ? 1 : -1;
    const panFrames = Math.max(1, framesPerPhoto - 1);
    // Each still is already looped at 30 fps. Emit exactly one output frame
    // per input frame; using d=framesPerPhoto here would multiply the duration
    // and let the first photo consume the whole export.
    const progress = "on/" + panFrames;
    const x = "(iw-iw/zoom)/2+(" + progress + "-0.5)*(iw-iw/zoom)*0.7*" + panDirection;
    return `[${index}:v]scale=${Math.round(width * 1.12)}:${Math.round(height * 1.12)}:force_original_aspect_ratio=increase,crop=${Math.round(width * 1.12)}:${Math.round(height * 1.12)},setsar=1,zoompan=z='${zoom}':x='${x}':y='(ih-ih/zoom)/2':d=1:s=${width}x${height}:fps=30,format=yuv420p[v${index}]`;
  });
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
    // Keep narration clear: music is a quiet bed and is dynamically ducked while speech is present.
    filters.push("[music]volume=0.30[musicbase]");
    // The voice signal is needed by both the sidechain detector and the final mix.
    // Split it explicitly: FFmpeg filter outputs cannot be consumed by two filters directly.
    filters.push("[voice]asplit=2[voiceSidechain][voiceMix]");
    filters.push("[musicbase][voiceSidechain]sidechaincompress=threshold=0.025:ratio=8:attack=25:release=650:makeup=1[ducked]");
    filters.push("[voiceMix]apad=whole_dur=" + totalDuration + ",atrim=duration=" + totalDuration + "[voicefinal]");
    filters.push("[ducked]apad=whole_dur=" + totalDuration + ",atrim=duration=" + totalDuration + "[musicfinal]");
    filters.push("[voicefinal][musicfinal]amix=inputs=2:duration=longest:dropout_transition=2:normalize=0,alimiter=limit=0.95,afade=t=in:st=0:d=0.8,afade=t=out:st=" +
      Math.max(0, totalDuration - 2) + ":d=" + Math.min(2, totalDuration) + "[outa]");
  } else if (voiceFiles.length) {
    filters.push("[voice]apad=whole_dur=" + totalDuration + ",atrim=duration=" + totalDuration +
      ",alimiter=limit=0.95,afade=t=in:st=0:d=0.15,afade=t=out:st=" +
      Math.max(0, totalDuration - 0.5) + ":d=" + Math.min(0.5, totalDuration) + "[outa]");
  } else if (musicFiles.length) {
    filters.push("[music]volume=0.30,apad=whole_dur=" + totalDuration + ",atrim=duration=" + totalDuration +
      ",alimiter=limit=0.95,afade=t=in:st=0:d=1,afade=t=out:st=" +
      Math.max(0, totalDuration - 2) + ":d=" + Math.min(2, totalDuration) + "[outa]");
  }

  args.push("-filter_complex", filters.join(";"), "-map", "[outv]");
  if (voiceFiles.length || musicFiles.length) {
    args.push("-map", "[outa]", "-c:a", "aac", "-b:a", "192k");
  } else {
    args.push("-an");
  }

  args.push("-t", String(totalDuration), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
    "-pix_fmt", "yuv420p", "-r", "30", "-movflags", "+faststart",
    "-progress", "pipe:1", "-nostats", save.filePath);

  try {
    return await new Promise((resolve, reject) => {
      const child = spawn(ffmpeg, args);
      const encodingStartedAt = Date.now();
      let errorText = "";
      let progressBuffer = "";
      let progressValues = {};

      const emitProgress = () => {
        const rawTime = progressValues.out_time_us ?? progressValues.out_time_ms;
        let processedSeconds = Number(rawTime) / 1000000;
        if (!Number.isFinite(processedSeconds) || processedSeconds < 0) {
          processedSeconds = parseProgressTime(progressValues.out_time || "00:00:00");
        }
        processedSeconds = Math.min(totalDuration, Math.max(0, processedSeconds));

        const elapsedEncoding = Math.max(0.1, (Date.now() - encodingStartedAt) / 1000);
        const elapsedTotal = Math.max(0, (Date.now() - exportStartedAt) / 1000);
        const reportedSpeed = Number.parseFloat(String(progressValues.speed || "").replace(/x$/i, ""));
        const effectiveSpeed = Number.isFinite(reportedSpeed) && reportedSpeed > 0
          ? reportedSpeed
          : processedSeconds > 0 ? processedSeconds / elapsedEncoding : 0;
        const remainingSeconds = effectiveSpeed > 0
          ? Math.max(0, (totalDuration - processedSeconds) / effectiveSpeed)
          : null;
        const percent = totalDuration > 0
          ? Math.min(99, Math.max(0, (processedSeconds / totalDuration) * 100))
          : 0;

        sendExportProgress(event, {
          stage: "encoding",
          percent,
          processedSeconds,
          totalSeconds: totalDuration,
          elapsedSeconds: elapsedTotal,
          remainingSeconds,
          speed: effectiveSpeed > 0 ? effectiveSpeed : null
        });
      };

      child.stdout.on("data", (chunk) => {
        progressBuffer += chunk.toString();
        const lines = progressBuffer.split(/\r?\n/);
        progressBuffer = lines.pop() || "";
        for (const line of lines) {
          const separator = line.indexOf("=");
          if (separator < 0) continue;
          const key = line.slice(0, separator);
          const value = line.slice(separator + 1);
          progressValues[key] = value;
          if (key === "progress") {
            emitProgress();
            progressValues = {};
          }
        }
      });

      child.stderr.on("data", (chunk) => {
        errorText = (errorText + chunk.toString()).slice(-12000);
      });
      child.on("error", (error) => {
        sendExportProgress(event, { stage: "error", message: error.message });
        reject(error);
      });
      child.on("close", (code) => {
        if (code === 0) {
          sendExportProgress(event, {
            stage: "completed",
            percent: 100,
            processedSeconds: totalDuration,
            totalSeconds: totalDuration,
            elapsedSeconds: Math.max(0, (Date.now() - exportStartedAt) / 1000),
            remainingSeconds: 0,
            speed: null
          });
          resolve({ canceled: false, filePath: save.filePath });
        } else {
          const message = errorText.slice(-1800) || `FFmpeg завершился с кодом ${code}`;
          sendExportProgress(event, { stage: "error", message });
          reject(new Error(message));
        }
      });
    });
  } finally {
    preparedImages.cleanup();
  }
});
