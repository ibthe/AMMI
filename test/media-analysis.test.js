const test = require("node:test");
const assert = require("node:assert/strict");
const { parseMediaInfo, parseTechnicalDefects } = require("../src/media-analysis");

test("parses duration, video dimensions, codec, frame rate and audio stream", () => {
  const stderr = [
    "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'sample.mp4':",
    "  Duration: 00:01:23.45, start: 0.000000, bitrate: 5421 kb/s",
    "    Stream #0:0(und): Video: h264 (High), yuv420p, 1920x1080, 30 fps, 30 tbr",
    "    Stream #0:1(und): Audio: aac (LC), 48000 Hz, stereo, fltp"
  ].join("\n");
  assert.deepEqual(parseMediaInfo(stderr), {
    durationSeconds: 83.45,
    width: 1920,
    height: 1080,
    frameRate: 30,
    videoCodec: "h264",
    bitrateKbps: 5421,
    hasAudio: true,
    audioCodec: "aac"
  });
});

test("rejects input without a readable video stream", () => {
  assert.throws(() => parseMediaInfo("Duration: 00:00:10.00\nStream #0:0 Audio: aac"), /поддерживаемый видеопоток/);
});

test("parses black-frame intervals from FFmpeg blackdetect output", () => {
  const parsed = parseTechnicalDefects(
    "[blackdetect] black_start:1.000 black_end:2.500 black_duration:1.500"
  );
  assert.deepEqual(parsed.blackSegments, [{ start: 1, end: 2.5 }]);
  assert.deepEqual(parsed.freezeSegments, []);
});

test("pairs FFmpeg freezedetect start and duration events", () => {
  const parsed = parseTechnicalDefects([
    "[freezedetect] lavfi.freezedetect.freeze_start: 4.25",
    "[freezedetect] lavfi.freezedetect.freeze_duration: 2.0",
    "[freezedetect] lavfi.freezedetect.freeze_end: 6.25"
  ].join("\\n"));
  assert.deepEqual(parsed.freezeSegments, [{ start: 4.25, end: 6.25 }]);
});

test("returns empty defect lists when FFmpeg detects no defects", () => {
  assert.deepEqual(parseTechnicalDefects("frame=120 fps=30"), {
    blackSegments: [],
    freezeSegments: []
  });
});
