// A tree of figures (roadmap §9): pure helpers, no Worker needed. From server/:
// node --test test/tree.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextFigures, figureTree, stepChoices, stepGaps } from "../../src/stats.js";
import { FLOWS, FIG_IDS } from "../../src/catalog.js";

test("nextFigures lists the figures that follow, with the flows that teach each move", () => {
  const flows = [
    { id: "f1", steps: ["star", "throne", "whale"] },
    { id: "f2", steps: ["star", "throne"] },
    { id: "f3", steps: ["star", "bird", "star", "throne"] },
    { id: "f4", steps: ["throne", "star"] }
  ];
  assert.deepEqual(nextFigures("star", flows), [{ id: "throne", via: ["f1", "f2", "f3"] }, { id: "bird", via: ["f3"] }]);
  assert.deepEqual(nextFigures("throne", flows), [{ id: "whale", via: ["f1"] }, { id: "star", via: ["f4"] }]);
  assert.deepEqual(nextFigures("whale", flows), []);
});

test("nextFigures skips repeats, non-figures and broken input", () => {
  const flows = [
    { id: "a", steps: ["star", "star", "x-flow", "throne"] },
    { id: "b", steps: "star,throne" },
    { id: "c" },
    null,
    { id: "d", steps: ["star", 7, "star", "throne"] }
  ];
  const isFig = (id) => id !== "x-flow";
  assert.deepEqual(nextFigures("star", flows, isFig), [{ id: "throne", via: ["d"] }]);
  assert.deepEqual(nextFigures("star", null), []);
  assert.deepEqual(nextFigures("__proto__", [{ id: "e", steps: ["__proto__", "constructor"] }]), [{ id: "constructor", via: ["e"] }]);
});

test("the built-in flows give known moves between built-in figures", () => {
  const isFig = (id) => FIG_IDS.has ? FIG_IDS.has(id) : FIG_IDS.includes(id);
  const next = nextFigures("front-bird", FLOWS, isFig);
  const throne = next.find((n) => n.id === "throne");
  assert.ok(throne, "front bird → throne");
  assert.deepEqual(throne.via, ["bird-throne", "throne-family"]);
  let edges = 0;
  for (const id of new Set(FLOWS.flatMap((f) => f.steps || []))) {
    for (const n of nextFigures(id, FLOWS, isFig)) {
      assert.ok(isFig(n.id), n.id);
      edges++;
    }
  }
  assert.ok(edges >= 39, "edges: " + edges);
});

test("stepChoices puts the known next figures first and leaves out the flow being edited", () => {
  const flows = [
    { id: "f1", steps: ["star", "throne", "whale"] },
    { id: "f2", steps: ["star", "throne"] },
    { id: "f3", steps: ["star", "bird"] },
    { id: "me", steps: ["star", "whale"] }
  ];
  const all = ["bird", "star", "throne", "whale"];
  assert.deepEqual(stepChoices("star", flows, all, "me"), { next: ["throne", "bird"], rest: ["star", "whale"] });
  assert.deepEqual(stepChoices("star", flows, all), { next: ["throne", "bird", "whale"], rest: ["star"] });
  assert.deepEqual(stepChoices("", flows, all), { next: [], rest: all });
  assert.deepEqual(stepChoices("star", flows, ["throne", 5, "whale"], "me"), { next: ["throne"], rest: ["whale"] });
  assert.deepEqual(stepChoices("star", null, null), { next: [], rest: [] });
});

test("stepGaps flags moves no other flow teaches", () => {
  const flows = [{ id: "f1", steps: ["star", "throne", "whale"] }, { id: "me", steps: ["star", "whale"] }];
  assert.deepEqual(stepGaps(["star", "throne", "whale"], flows, "me"), []);
  assert.deepEqual(stepGaps(["star", "whale"], flows, "me"), [1]);
  assert.deepEqual(stepGaps(["star", "whale"], flows), []);
  assert.deepEqual(stepGaps(["whale", "star", "star", "throne", "bird"], flows, "me"), [1, 4]);
  assert.deepEqual(stepGaps(["star"], flows), []);
  assert.deepEqual(stepGaps("star,whale", flows), []);
  assert.deepEqual(stepGaps(["star", "whale"], [null, { id: "x", steps: "star,whale" }]), [1]);
});

test("in the built-in catalog, Front bird suggests Throne and Star → Whale is a gap", () => {
  const ids = [...FIG_IDS];
  const { next, rest } = stepChoices("front-bird", FLOWS, ids);
  assert.ok(next.includes("throne"));
  assert.ok(!rest.includes("throne"));
  assert.equal(next.length + rest.length, ids.length);
  assert.deepEqual(stepGaps(["star", "whale"], FLOWS), [1]);
  assert.deepEqual(stepGaps(["front-bird", "throne"], FLOWS), []);
});

test("figureTree adds a second level and never loops back to the root", () => {
  const flows = [
    { id: "f1", steps: ["star", "throne", "whale"] },
    { id: "f2", steps: ["star", "throne", "star"] },
    { id: "f3", steps: ["star", "bird", "throne", "bird"] }
  ];
  assert.deepEqual(figureTree("star", flows), [
    { id: "throne", via: ["f1", "f2"], next: [{ id: "whale", via: ["f1"] }, { id: "bird", via: ["f3"] }] },
    { id: "bird", via: ["f3"], next: [{ id: "throne", via: ["f3"] }] }
  ]);
  assert.deepEqual(figureTree("whale", flows), []);
  assert.deepEqual(figureTree("star", null), []);
  const isFig = (id) => id !== "whale";
  assert.deepEqual(figureTree("star", flows, isFig)[0].next, [{ id: "bird", via: ["f3"] }]);
});

test("figureTree on the built-in flows: every node is a built-in figure, no root in the second level", () => {
  const figs = new Set(FIG_IDS);
  for (const id of FIG_IDS) {
    for (const n of figureTree(id, FLOWS, (x) => figs.has(x))) {
      assert.ok(figs.has(n.id) && n.id !== id);
      for (const m of n.next) assert.ok(figs.has(m.id) && m.id !== id && m.id !== n.id && m.via.length > 0);
    }
  }
});
