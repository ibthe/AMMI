const test = require("node:test");
const assert = require("node:assert/strict");
const { buildVideoRenderArgs } = require("../src/video-renderer");

test("builds a landscape MP4 render with normalized video and source audio", () => {
  const result = buildVideoRenderArgs({
    shots: [{
      sourcePath: "/media/clip.mp4",
      sourceStart: 2,
      durationSeconds: 4,
      sourceHasAudio: true
    }]
  }, "16:9", "/output/final.mp4");

  assert.equal(result.totalDurationSeconds, 4);
  assert.ok(result.args.includes("/media/clip.mp4"));
  assert.ok(result.args.includes("-map"));
  assert.ok(result.args.includes("[outv]"));
  assert.ok(result.args.includes("[outa]"));
  assert.ok(result.args.some((arg) => arg.includes("scale=1920:1080")));
  assert.ok(result.args.some((arg) => arg.includes("concat=n=1:v=1:a=1")));
  assert.equal(result.args.at(-1), "/output/final.mp4");
});

test("adds a silent audio stream when a source clip has no audio", () => {
  const result = buildVideoRenderArgs({
    shots: [{
      sourcePath: "/media/silent.mov",
      sourceStart: 0,
      durationSeconds: 2.5,
      sourceHasAudio: false
    }]
  }, "9:16", "/output/short.mp4");

  assert.ok(result.args.includes("anullsrc=channel_layout=stereo:sample_rate=48000"));
  assert.ok(result.args.some((arg) => arg.includes("scale=1080:1920")));
  assert.equal(result.totalDurationSeconds, 2.5);
});

test("supports multiple ordered scenes and sums their durations", () => {
  const result = buildVideoRenderArgs({
    shots: [
      { sourcePath: "/media/a.mp4", sourceStart: 0, durationSeconds: 3, sourceHasAudio: true },
      { sourcePath: "/media/b.mp4", sourceStart: 8, durationSeconds: 5, sourceHasAudio: false }
    ]
  }, "16:9", "/output/timeline.mp4");

  assert.equal(result.totalDurationSeconds, 8);
  assert.ok(result.args.some((arg) => arg.includes("concat=n=2:v=1:a=1")));
  assert.ok(result.args.includes("/media/a.mp4"));
  assert.ok(result.args.includes("/media/b.mp4"));
});

test("rejects invalid render plans and formats", () => {
  assert.throws(() => buildVideoRenderArgs({ shots: [] }, "16:9", "/out.mp4"), /нет сцен/);
  assert.throws(() => buildVideoRenderArgs({ shots: [{}] }, "16:9", "/out.mp4"), /Некорректные параметры/);
  assert.throws(() => buildVideoRenderArgs({ shots: [{}] }, "4:3", "/out.mp4"), /неизвестный формат/);
});
