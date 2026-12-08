const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

function runFfmpeg(ffmpeg, args, onStderr) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args);
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      stderr = (stderr + text).slice(-50000);
      onStderr?.(text);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(stderr);
      else reject(new Error(stderr.slice(-3000) || "FFmpeg завершился с кодом " + code));
    });
  });
}

function parseMediaInfo(stderr) {
  const durationMatch = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
  const duration = durationMatch
    ? Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3])
    : null;

  const videoLine = stderr.split(/\r?\n/).find((line) => /Stream #.*Video:/.test(line)) || "";
  const audioLine = stderr.split(/\r?\n/).find((line) => /Stream #.*Audio:/.test(line)) || "";
  const dimensions = videoLine.match(/(\d{2,5})x(\d{2,5})(?:\s|,|\[|$)/);
  const frameRate = videoLine.match(/(\d+(?:\.\d+)?)\s*fps/);
  const codec = videoLine.match(/Video:\s*([^,\s]+)/);
  const bitrate = stderr.match(/bitrate:\s*(\d+(?:\.\d+)?)\s*kb\/s/i);

  if (!videoLine || !dimensions) {
    throw new Error("В файле не найден поддерживаемый видеопоток.");
  }

  return {
    durationSeconds: duration,
    width: Number(dimensions[1]),
    height: Number(dimensions[2]),
    frameRate: frameRate ? Number(frameRate[1]) : null,
    videoCodec: codec ? codec[1] : "не определён",
    bitrateKbps: bitrate ? Number(bitrate[1]) : null,
    hasAudio: Boolean(audioLine),
    audioCodec: audioLine.match(/Audio:\s*([^,\s]+)/)?.[1] || null
  };
}

async function analyzeVideo(ffmpeg, filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error("Исходный файл не найден.");
  }

  const infoOutput = await runFfmpeg(ffmpeg, ["-hide_banner", "-i", filePath, "-t", "0.01", "-f", "null", "-"]);
  const media = parseMediaInfo(infoOutput);
  const sceneOutput = await runFfmpeg(ffmpeg, [
    "-hide_banner", "-i", filePath,
    "-vf", "select='gt(scene,0.30)',showinfo",
    "-an", "-f", "null", "-"
  ]);
  const sceneTimes = [...sceneOutput.matchAll(/pts_time:([0-9]+(?:\.[0-9]+)?)/g)]
    .map((match) => Number(match[1]))
    .filter((time) => Number.isFinite(time) && time > 0)
    .filter((time, index, all) => index === 0 || time - all[index - 1] > 0.5);

  return {
    path: filePath,
    name: path.basename(filePath),
    sizeBytes: fs.statSync(filePath).size,
    ...media,
    detectedSceneChanges: sceneTimes.length,
    sceneTimes,
    analysisLevel: "technical-and-scene-boundaries"
  };
}

module.exports = { analyzeVideo };
