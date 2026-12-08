const path = require("node:path");

/**
 * Converts technical scene-boundary analysis into a conservative edit decision list.
 * This first pass never discards source footage: it preserves every detected shot
 * in source order so later editorial passes can score and shorten shots safely.
 */
function buildEditDecisionList(analyses, options = {}) {
  if (!Array.isArray(analyses) || analyses.length === 0) {
    throw new Error("Для построения плана монтажа нужны результаты анализа видео.");
  }

  const minShotSeconds = Number.isFinite(options.minShotSeconds)
    ? Math.max(0, options.minShotSeconds)
    : 0.8;
  const maxShotSeconds = Number.isFinite(options.maxShotSeconds)
    ? Math.max(minShotSeconds, options.maxShotSeconds)
    : 8;

  const shots = [];
  const sourceSummary = [];
  let timelineCursor = 0;

  for (const analysis of analyses) {
    if (analysis?.error) {
      sourceSummary.push({
        name: analysis.name || path.basename(analysis.path || "unknown"),
        status: "error",
        error: analysis.error
      });
      continue;
    }

    const duration = Number(analysis?.durationSeconds);
    if (!Number.isFinite(duration) || duration <= 0) {
      sourceSummary.push({
        name: analysis?.name || path.basename(analysis?.path || "unknown"),
        status: "skipped",
        error: "Не удалось определить длительность видео."
      });
      continue;
    }

    const boundaries = [0];
    for (const value of Array.isArray(analysis.sceneTimes) ? analysis.sceneTimes : []) {
      const time = Number(value);
      if (Number.isFinite(time) && time > 0.05 && time < duration - 0.05) {
        boundaries.push(time);
      }
    }
    boundaries.push(duration);
    boundaries.sort((a, b) => a - b);

    const unique = boundaries.filter((time, index) =>
      index === 0 || time - boundaries[index - 1] > 0.05
    );

    const sourceShots = [];
    for (let index = 0; index < unique.length - 1; index += 1) {
      const start = unique[index];
      const end = unique[index + 1];
      const shotDuration = end - start;
      if (shotDuration <= 0.05) continue;

      const shot = {
        id: `shot-${shots.length + 1}`,
        sourcePath: analysis.path,
        sourceName: analysis.name || path.basename(analysis.path || "video"),
        sourceHasAudio: Boolean(analysis.hasAudio),
        sourceIndex: sourceSummary.length,
        sceneIndex: sourceShots.length + 1,
        sourceStart: Number(start.toFixed(3)),
        sourceEnd: Number(end.toFixed(3)),
        durationSeconds: Number(shotDuration.toFixed(3)),
        timelineStart: Number(timelineCursor.toFixed(3)),
        timelineEnd: Number((timelineCursor + shotDuration).toFixed(3)),
        reviewFlag: shotDuration < minShotSeconds
          ? "very-short-shot"
          : shotDuration > maxShotSeconds
            ? "long-shot"
            : null
      };
      shots.push(shot);
      sourceShots.push(shot);
      timelineCursor += shotDuration;
    }

    sourceSummary.push({
      name: analysis.name || path.basename(analysis.path || "video"),
      status: "included",
      durationSeconds: Number(duration.toFixed(3)),
      detectedSceneChanges: unique.length - 2,
      plannedShots: sourceShots.length
    });
  }

  if (shots.length === 0) {
    throw new Error("Не удалось сформировать монтажный план: нет пригодных видеоматериалов.");
  }

  return {
    version: 1,
    strategy: "conservative-scene-order",
    preservesAllDetectedFootage: true,
    shots,
    sources: sourceSummary,
    shotCount: shots.length,
    totalDurationSeconds: Number(timelineCursor.toFixed(3)),
    reviewFlags: shots.filter((shot) => shot.reviewFlag).length
  };
}

module.exports = { buildEditDecisionList };
