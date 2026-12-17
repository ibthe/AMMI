const path = require("node:path");

/**
 * Converts technical scene-boundary analysis into a conservative edit decision list.
 * This first pass never discards source footage: it preserves every detected shot
 * in source order so later editorial passes can score and shorten shots safely.
 */
function overlapRatio(start, end, segments) {
  if (!Array.isArray(segments) || segments.length === 0 || end <= start) return 0;
  const clipped = segments.map((segment) => ({
    start: Math.max(start, Number(segment.start)),
    end: Math.min(end, Number(segment.end))
  })).filter((segment) => Number.isFinite(segment.start) &&
    Number.isFinite(segment.end) && segment.end > segment.start)
    .sort((a, b) => a.start - b.start);
  let covered = 0;
  let cursor = start;
  for (const segment of clipped) {
    const left = Math.max(cursor, segment.start);
    if (segment.end > left) {
      covered += segment.end - left;
      cursor = segment.end;
    }
  }
  return Math.min(1, covered / (end - start));
}

function scoreShotQuality(start, end, analysis = {}) {
  const blackRatio = overlapRatio(start, end, analysis.blackSegments);
  const freezeRatio = overlapRatio(start, end, analysis.freezeSegments);
  const score = Math.max(0, Math.round(100 * (1 - Math.min(1, blackRatio * 1.5 + freezeRatio * 0.75))));
  const flags = [];
  if (blackRatio >= 0.10) flags.push("black-frames");
  if (freezeRatio >= 0.35) flags.push("possible-freeze");
  return {
    score,
    blackRatio: Number(blackRatio.toFixed(3)),
    freezeRatio: Number(freezeRatio.toFixed(3)),
    flags
  };
}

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

      const quality = scoreShotQuality(start, end, analysis);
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
        qualityScore: quality.score,
        blackFrameRatio: quality.blackRatio,
        frozenFrameRatio: quality.freezeRatio,
        qualityFlags: quality.flags,
        timelineStart: Number(timelineCursor.toFixed(3)),
        timelineEnd: Number((timelineCursor + shotDuration).toFixed(3)),
        reviewFlag: shotDuration < minShotSeconds
          ? "very-short-shot"
          : shotDuration > maxShotSeconds
            ? "long-shot"
            : quality.flags.length ? "technical-defect" : null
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
    strategy: "scene-order-with-technical-quality-review",
    preservesAllDetectedFootage: true,
    shots,
    sources: sourceSummary,
    shotCount: shots.length,
    totalDurationSeconds: Number(timelineCursor.toFixed(3)),
    reviewFlags: shots.filter((shot) => shot.reviewFlag).length,
    qualityReviewedShots: shots.filter((shot) => Array.isArray(shot.qualityFlags)).length,
    lowQualityShots: shots.filter((shot) => shot.qualityScore < 70).length
  };
}

module.exports = { buildEditDecisionList, scoreShotQuality, overlapRatio };
