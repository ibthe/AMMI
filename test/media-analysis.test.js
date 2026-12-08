const test = require("node:test");
const assert = require("node:assert/strict");
const { parseMediaInfo } = require("../src/media-analysis");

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
