const { spawn } = require("node:child_process");
const fs = require("node:fs");

function buildVideoRenderArgs(plan, format, outputPath) {
  if (!plan || !Array.isArray(plan.shots) || plan.shots.length === 0) {
    throw new Error("В монтажном плане нет сцен для экспорта.");
  }
  if (!["16:9", "9:16"].includes(format)) {
    throw new Error("Выбран неизвестный формат видео.");
  }
  if (typeof outputPath !== "string" || !outputPath.trim()) {
    throw new Error("Не задан путь сохранения видео.");
  }

  const portrait = format === "9:16";
  const width = portrait ? 1080 : 1920;
  const height = portrait ? 1920 : 1080;
  const args = ["-y", "-hide_banner"];
  const filters = [];
  const concatInputs = [];
  let inputIndex = 0;
  let totalDuration = 0;

  plan.shots.forEach((shot, index) => {
    const start = Number(shot.sourceStart);
    const duration = Number(shot.durationSeconds);
    if (typeof shot.sourcePath !== "string" || !shot.sourcePath ||
        !Number.isFinite(start) || start < 0 ||
        !Number.isFinite(duration) || duration <= 0) {
      throw new Error(`Некорректные параметры сцены №${index + 1}.`);
    }

    args.push("-ss", String(start), "-t", String(duration), "-i", shot.sourcePath);
    const videoInput = inputIndex;
    inputIndex += 1;
    filters.push(
      `[${videoInput}:v:0]setpts=PTS-STARTPTS,scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=30,format=yuv420p[v${index}]`
    );

    if (shot.sourceHasAudio) {
      filters.push(
        `[${videoInput}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS,apad=whole_dur=${duration},atrim=duration=${duration}[a${index}]`
      );
    } else {
      args.push("-f", "lavfi", "-t", String(duration), "-i", "anullsrc=channel_layout=stereo:sample_rate=48000");
      filters.push(
        `[${inputIndex}:a:0]atrim=duration=${duration},asetpts=PTS-STARTPTS[a${index}]`
      );
      inputIndex += 1;
    }

    concatInputs.push(`[v${index}][a${index}]`);
    totalDuration += duration;
  });

  filters.push(
    concatInputs.join("") + `concat=n=${plan.shots.length}:v=1:a=1[outv][outa]`
  );
  args.push(
    "-filter_complex", filters.join(";"),
    "-map", "[outv]", "-map", "[outa]",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
    "-pix_fmt", "yuv420p", "-r", "30",
    "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
    "-t", totalDuration.toFixed(3),
    "-movflags", "+faststart",
    "-progress", "pipe:1", "-nostats",
    outputPath
  );

  return { args, totalDurationSeconds: totalDuration };
}

function renderVideo(ffmpegPath, plan, format, outputPath, onProgress = () => {}) {
  const { args, totalDurationSeconds } = buildVideoRenderArgs(plan, format, outputPath);
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args);
    let stderr = "";
    let stdoutBuffer = "";
    let progress = {};

    child.stdout.on("data", (chunk) => {
      stdoutBuffer += chunk.toString();
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() || "";
      for (const line of lines) {
        const separator = line.indexOf("=");
        if (separator < 0) continue;
        progress[line.slice(0, separator)] = line.slice(separator + 1);
        if (line.startsWith("progress=")) {
          const raw = Number(progress.out_time_us ?? progress.out_time_ms);
          const processed = Number.isFinite(raw) && raw >= 0
            ? Math.min(totalDurationSeconds, raw / 1000000)
            : 0;
          const speed = Number.parseFloat(String(progress.speed || "").replace(/x$/i, ""));
          onProgress({
            stage: "encoding",
            percent: totalDurationSeconds > 0 ? Math.min(99, processed / totalDurationSeconds * 100) : 0,
            processedSeconds: processed,
            totalSeconds: totalDurationSeconds,
            speed: Number.isFinite(speed) && speed > 0 ? speed : null,
            remainingSeconds: Number.isFinite(speed) && speed > 0
              ? Math.max(0, (totalDurationSeconds - processed) / speed)
              : null
          });
          progress = {};
        }
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-12000);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(stderr.slice(-3000) || `FFmpeg завершился с кодом ${code}`));
        return;
      }
      try {
        if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size === 0) {
          reject(new Error("FFmpeg завершился без ошибки, но выходной файл не создан."));
          return;
        }
        resolve({ filePath: outputPath, totalDurationSeconds });
      } catch (error) {
        reject(error);
      }
    });
  });
}

module.exports = { buildVideoRenderArgs, renderVideo };
