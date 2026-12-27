// Hide figures and flows by level (roadmap §6, step a): pure helpers, no Worker needed. From server/:
// node --test test/levels.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanHiddenLevels, toggleLevel, splitByLevel } from "../../src/stats.js";

test("cleanHiddenLevels keeps levels 1-4 only, once, in order", () => {
  assert.deepEqual(cleanHiddenLevels(null), { figures: [], flows: [] });
  assert.deepEqual(cleanHiddenLevels("x"), { figures: [], flows: [] });
  assert.deepEqual(cleanHiddenLevels({ figures: [4, "2", 2, 9, 0, -1, "x", null, 3.5], flows: "1,2" }), { figures: [2, 4], flows: [] });
  assert.deepEqual(cleanHiddenLevels({ flows: [3, 1, 4, 2, 2], other: [1] }), { figures: [], flows: [1, 2, 3, 4] });
});

test("toggleLevel hides and shows one level", () => {
  assert.deepEqual(toggleLevel([], 3), [3]);
  assert.deepEqual(toggleLevel([3], 1), [1, 3]);
  assert.deepEqual(toggleLevel([1, 3], "3"), [1]);
  assert.deepEqual(toggleLevel([1], 7), [1]);
  const h = [2];
  toggleLevel(h, 4);
  assert.deepEqual(h, [2], "does not change its input");
});

test("splitByLevel counts what the hidden levels take away", () => {
  const list = [{ id: "a", level: 1 }, { id: "b", level: 3 }, { id: "c", level: 3 }, { id: "d", level: 4 }];
  assert.deepEqual(splitByLevel(list, []), { shown: list, hiddenN: 0 });
  const r = splitByLevel(list, [3, 4]);
  assert.deepEqual(r.shown.map((i) => i.id), ["a"]);
  assert.equal(r.hiddenN, 3);
  assert.deepEqual(splitByLevel(list, [1, 2, 3, 4]), { shown: [], hiddenN: 4 });
  assert.deepEqual(splitByLevel([], [1]), { shown: [], hiddenN: 0 });
});
