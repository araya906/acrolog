// Hide figures and flows by level (roadmap §6, steps a and b): pure helpers, no Worker needed. From server/:
// node --test test/levels.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanHiddenLevels, toggleLevel, splitByLevel, levelGroups } from "../../src/stats.js";

test("cleanHiddenLevels keeps levels 1-4 only, once, in order", () => {
  assert.deepEqual(cleanHiddenLevels(null), { figures: [], flows: [], library: [] });
  assert.deepEqual(cleanHiddenLevels("x"), { figures: [], flows: [], library: [] });
  assert.deepEqual(cleanHiddenLevels({ figures: [4, "2", 2, 9, 0, -1, "x", null, 3.5], flows: "1,2" }), { figures: [2, 4], flows: [], library: [] });
  assert.deepEqual(cleanHiddenLevels({ flows: [3, 1, 4, 2, 2], other: [1] }), { figures: [], flows: [1, 2, 3, 4], library: [] });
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

test("levelGroups puts items under their level, in order, and marks folded levels", () => {
  const list = [{ id: "d", level: 4 }, { id: "a", level: 1 }, { id: "b", level: 3 }, { id: "c", level: 3 }, { id: "x", level: 9 }];
  const g = levelGroups(list);
  assert.deepEqual(g.map((x) => [x.level, x.items.map((i) => i.id), x.folded]), [[1, ["a"], false], [3, ["b", "c"], false], [4, ["d"], false]]);
  const f = levelGroups(list, [3, 2]);
  assert.deepEqual(f.map((x) => x.folded), [false, true, false], "an empty folded level has no heading");
  assert.equal(f[1].items.length, 2, "a folded level keeps its items for the count");
  assert.deepEqual(levelGroups([], [1]), []);
});

test("folded levels are stored like hidden ones and survive bad data", () => {
  let folded = cleanHiddenLevels(null).flows;
  folded = toggleLevel(folded, "2");
  folded = toggleLevel(folded, 4);
  assert.deepEqual(cleanHiddenLevels({ flows: folded }).flows, [2, 4]);
  assert.deepEqual(toggleLevel(folded, 2), [4]);
  assert.deepEqual(cleanHiddenLevels({ flows: [2, "<b>", 4] }).flows, [2, 4]);
});
