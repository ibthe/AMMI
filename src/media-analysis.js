const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

function runFfmpeg(ffmpeg, args, onStderr) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args);
    let stderrHead = "";
    let stderrTail = "";
    child.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      if (stderrHead.length < 20000) stderrHead += text.slice(0, 20000 - stderrHead.length);
      stderrTail = (stderrTail + text).slice(-30000);
      onStderr?.(text);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      const stderr = stderrHead + "\n...\n" + stderrTail;
      if (code === 0) resolve(stderr);
      else reject(new Error(stderrTail.slice(-3000) || "FFmpeg завершился с кодом " + code));
    });
  });
}

function parseMediaInfo(stderr) {
  const durationMatch = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
  const duration = durationMatch
    ? Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3])
    : null;

  const lines = stderr.split(/\r?\n/);
  const videoLine = lines.find((line) => /Stream #.*Video:/.test(line)) || "";
  const audioLine = lines.find((line) => /Stream #.*Audio:/.test(line)) || "";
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

  const infoOutput = await runFfmpeg(ffmpeg, [
    "-hide_banner", "-i", filePath, "-t", "0.01", "-f", "null", "-"
  ]);
  const media = parseMediaInfo(infoOutput);

  const sceneTimes = [];
  let sceneBuffer = "";
  const collectSceneLines = (chunk) => {
    sceneBuffer += chunk;
    const lines = sceneBuffer.split(/\r?\n/);
    sceneBuffer = lines.pop() || "";
    for (const line of lines) {
      const match = line.match(/pts_time:([0-9]+(?:\.[0-9]+)?)/);
      if (!match) continue;
      const time = Number(match[1]);
      if (Number.isFinite(time) && time > 0 &&
          (sceneTimes.length === 0 || time - sceneTimes[sceneTimes.length - 1] > 0.5)) {
        sceneTimes.push(time);
      }
    }
  };

  await runFfmpeg(ffmpeg, [
    "-hide_banner", "-i", filePath,
    "-vf", "select='gt(scene,0.30)',showinfo",
    "-an", "-f", "null", "-"
  ], collectSceneLines);

  const finalMatch = sceneBuffer.match(/pts_time:([0-9]+(?:\.[0-9]+)?)/);
  if (finalMatch) {
    const time = Number(finalMatch[1]);
    if (Number.isFinite(time) && time > 0 &&
        (sceneTimes.length === 0 || time - sceneTimes[sceneTimes.length - 1] > 0.5)) {
      sceneTimes.push(time);
    }
  }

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
