// One Library tab for figures and flows (roadmap §7): pure helpers, no Worker needed. From server/:
// node --test test/library.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanHiddenLevels, cleanLibFilter, libFilterForTab, libKindMatch, LIB_KINDS, newFor } from "../../src/stats.js";

test("cleanLibFilter keeps known kinds, and a category only for figures", () => {
  assert.deepEqual(cleanLibFilter(null), { kind: "all", cat: "all" });
  assert.deepEqual(cleanLibFilter({ kind: "pop" }), { kind: "pop", cat: "all" });
  assert.deepEqual(cleanLibFilter({ kind: "fig", cat: "trio" }), { kind: "fig", cat: "trio" });
  assert.deepEqual(cleanLibFilter({ kind: "fig", cat: "<b>" }), { kind: "fig", cat: "all" });
  assert.deepEqual(cleanLibFilter({ kind: "flow", cat: "trio" }), { kind: "flow", cat: "all" });
  assert.deepEqual(cleanLibFilter({ kind: "__proto__" }), { kind: "all", cat: "all" });
  assert.equal(LIB_KINDS[0], "all");
});

test("old tab names map onto the Library filter", () => {
  assert.deepEqual(libFilterForTab("figures"), { kind: "fig", cat: "all" });
  assert.deepEqual(libFilterForTab("flows"), { kind: "all", cat: "all" });
});

test("libKindMatch filters by kind, flow type and figure category", () => {
  const fig = { kind: "fig", cat: "lbase" }, trio = { kind: "fig", cat: "trio" };
  const tr = { kind: "flow", type: "transition" }, pop = { kind: "flow", type: "pop" };
  const cfig = { kind: "fig", cat: "lbase", community: true }, cflow = { kind: "flow", type: "flow", community: true };
  const all = [fig, trio, tr, pop, cfig, cflow, { kind: "other" }, null];
  const pick = (f) => all.filter((it) => libKindMatch(it, f));
  assert.deepEqual(pick({ kind: "all", cat: "all" }), [fig, trio, tr, pop, cfig, cflow]);
  assert.deepEqual(pick({ kind: "fig", cat: "all" }), [fig, trio, cfig]);
  assert.deepEqual(pick({ kind: "fig", cat: "lbase" }), [fig, cfig]);
  assert.deepEqual(pick({ kind: "flow", cat: "all" }), [cflow]);
  assert.deepEqual(pick({ kind: "fig", cat: "trio" }), [trio]);
  assert.deepEqual(pick({ kind: "transition", cat: "all" }), [tr]);
  assert.deepEqual(pick({ kind: "pop", cat: "all" }), [pop]);
  assert.deepEqual(pick({ kind: "community", cat: "all" }), [cfig, cflow]);
});

test("cleanHiddenLevels starts the Library from levels hidden on both old tabs", () => {
  assert.deepEqual(cleanHiddenLevels(null).library, []);
  assert.deepEqual(cleanHiddenLevels({ figures: [1, 4], flows: [4, 2] }).library, [4]);
  assert.deepEqual(cleanHiddenLevels({ figures: [1, 4], flows: [4], library: [] }).library, []);
  assert.deepEqual(cleanHiddenLevels({ library: [3, "1", 9, 1] }).library, [1, 3]);
  assert.deepEqual(cleanHiddenLevels({ library: "1" }).library, []);
});

test("newFor offers the kind the Library is filtered to first, with its type or category", () => {
  const plain = { first: "fig", fig: {}, flow: {} };
  assert.deepEqual(newFor(null), plain);
  assert.deepEqual(newFor({ kind: "all", cat: "all" }), plain);
  assert.deepEqual(newFor({ kind: "community", cat: "all" }), plain);
  assert.deepEqual(newFor({ kind: "fig", cat: "all" }), plain);
  assert.deepEqual(newFor({ kind: "fig", cat: "trio" }), { first: "fig", fig: { cat: "trio" }, flow: {} });
  assert.deepEqual(newFor({ kind: "fig", cat: "<b>" }), plain);
  assert.deepEqual(newFor({ kind: "pop", cat: "all" }), { first: "flow", fig: {}, flow: { type: "pop" } });
  assert.deepEqual(newFor({ kind: "washing" }), { first: "flow", fig: {}, flow: { type: "washing" } });
  assert.deepEqual(newFor({ kind: "transition", cat: "trio" }), { first: "flow", fig: {}, flow: { type: "transition" } });
  assert.deepEqual(newFor({ kind: "__proto__" }), plain);
});
