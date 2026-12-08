const test = require("node:test");
const assert = require("node:assert/strict");
const { buildEditDecisionList } = require("../src/automatic-montage");

test("builds an ordered edit decision list from detected scene boundaries", () => {
  const plan = buildEditDecisionList([
    {
      path: "/media/first.mp4",
      name: "first.mp4",
      durationSeconds: 12,
      sceneTimes: [4, 8]
    },
    {
      path: "/media/second.mov",
      name: "second.mov",
      durationSeconds: 5,
      sceneTimes: [2.5]
    }
  ]);

  assert.equal(plan.strategy, "conservative-scene-order");
  assert.equal(plan.preservesAllDetectedFootage, true);
  assert.equal(plan.shotCount, 5);
  assert.equal(plan.totalDurationSeconds, 17);
  assert.deepEqual(
    plan.shots.map((shot) => [shot.sourceName, shot.sourceStart, shot.sourceEnd]),
    [
      ["first.mp4", 0, 4],
      ["first.mp4", 4, 8],
      ["first.mp4", 8, 12],
      ["second.mov", 0, 2.5],
      ["second.mov", 2.5, 5]
    ]
  );
  assert.equal(plan.shots[3].timelineStart, 12);
});

test("flags unusually short and long shots without deleting them", () => {
  const plan = buildEditDecisionList([{
    path: "/media/test.mp4",
    name: "test.mp4",
    durationSeconds: 20,
    sceneTimes: [0.3, 10]
  }], { minShotSeconds: 0.8, maxShotSeconds: 8 });

  assert.equal(plan.shotCount, 3);
  assert.equal(plan.shots[0].reviewFlag, "very-short-shot");
  assert.equal(plan.shots[1].reviewFlag, "long-shot");
  assert.equal(plan.preservesAllDetectedFootage, true);
});

test("skips failed sources but reports them", () => {
  const plan = buildEditDecisionList([
    { path: "/media/broken.mp4", name: "broken.mp4", error: "decode failed" },
    { path: "/media/good.mp4", name: "good.mp4", durationSeconds: 3, sceneTimes: [] }
  ]);

  assert.equal(plan.shotCount, 1);
  assert.equal(plan.sources[0].status, "error");
  assert.equal(plan.sources[1].status, "included");
});

test("rejects an empty or unusable analysis set", () => {
  assert.throws(() => buildEditDecisionList([]), /нужны результаты анализа/);
  assert.throws(() => buildEditDecisionList([
    { name: "bad.mp4", durationSeconds: null, sceneTimes: [] }
  ]), /нет пригодных видеоматериалов/);
});
