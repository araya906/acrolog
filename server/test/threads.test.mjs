// Chats panel, step (b): comment threads on shared items. Helpers, and GET /v1/groups/:id/threads on a LOCAL Worker
// (never the live one). Setup as in flows.test.mjs, plus migrations 0003 and 0004 applied with --local; from server/:
// node --test test/threads.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanThread, cleanThreads, threadUnread, threadSummary, chatEntries, THREADS } from "../../src/groupcheck.js";

const BASE = process.env.BASE || "http://127.0.0.1:8787";
if (/workers\.dev|https:/.test(BASE)) throw new Error("Run these tests against a local Worker only.");
const rnd = () => "k" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) + Date.now();
const A = rnd(), B = rnd(), C = rnd();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(path, { method = "GET", key, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { Origin: "http://localhost:8124", ...(key && { Authorization: "Bearer " + key }), ...(body !== undefined && { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

const T1 = "c" + "1".repeat(15), T2 = "c" + "2".repeat(15);
const msg = (target, created, extra = {}) => ({ id: "m" + String(created).padStart(15, "0").slice(-15), target, text: "Hi", name: "Bo", mine: false, created, ...extra });

test("cleanThread: bounds, junk and mismatched targets dropped", () => {
  const ok = cleanThread({ target: T1, last: msg(T1, 5), others: [5, 4, "3", -1, "x"], count: 3 });
  assert.deepEqual(ok, { target: T1, last: { ...msg(T1, 5) }, others: [5, 4, 3], count: 3 });
  assert.equal(cleanThread({ target: "", last: msg("", 5) }), null); // the board is not a thread
  assert.equal(cleanThread({ target: "nope", last: msg("nope", 5) }), null);
  assert.equal(cleanThread({ target: T1, last: msg(T2, 5) }), null);
  assert.equal(cleanThread({ target: T1, last: { ...msg(T1, 5), text: "" } }), null);
  assert.equal(cleanThread(null), null);
  assert.equal(cleanThread({ target: T1, last: msg(T1, 5), count: -2 }).count, 1);
  assert.equal(cleanThread({ target: T1, last: msg(T1, 5), others: Array(500).fill(1) }).others.length, THREADS.others);
  const evil = cleanThread({ target: T1, last: msg(T1, 5, { text: "<img src=x onerror=alert(1)>\u202e", name: "<b>x</b>" }) });
  assert.ok(!evil.last.text.includes("\u202e")); // escaped when rendered; control/bidi characters already gone
});

test("cleanThreads: newest first, no duplicates, at most THREADS.max", () => {
  const list = cleanThreads({ threads: [{ target: T1, last: msg(T1, 5) }, { target: T2, last: msg(T2, 9) }, { target: T1, last: msg(T1, 7) }, "junk"] });
  assert.deepEqual(list.map((x) => x.target), [T2, T1]);
  assert.equal(list[1].last.created, 5); // the first one listed wins
  const many = Array.from({ length: 80 }, (_, i) => { const t = "c" + i.toString(16).padStart(15, "0"); return { target: t, last: msg(t, i + 1) }; });
  assert.equal(cleanThreads({ threads: many }).length, THREADS.max);
  assert.deepEqual(cleanThreads(null), []);
  assert.deepEqual(cleanThreads({ threads: "x" }), []);
});

test("threadUnread: others' comments after the time you last saw the thread", () => {
  const th = { others: [30, 20, 10] };
  assert.equal(threadUnread(th, 0), 3);
  assert.equal(threadUnread(th, 20), 1);
  assert.equal(threadUnread(th, 30), 0);
  assert.equal(threadUnread(th, "junk"), 3);
  assert.equal(threadUnread(null, 0), 0);
});

test("threadSummary: what an item sheet's Comments button says (step c)", () => {
  const list = [{ target: T1, count: 4, others: [30, 20, 10] }];
  assert.deepEqual(threadSummary(undefined, T1, 0), { known: false, count: 0, unread: 0 });
  assert.deepEqual(threadSummary(list, T1, 15), { known: true, count: 4, unread: 2 });
  assert.deepEqual(threadSummary(list, T2, 0), { known: true, count: 0, unread: 0 });
  assert.deepEqual(threadSummary([], T1, 0), { known: true, count: 0, unread: 0 });
  assert.deepEqual(threadSummary([null, { target: T1, count: "junk" }], T1, 0), { known: true, count: 0, unread: 0 });
});

test("chatEntries: boards and item threads together, newest first", () => {
  const gs = [{ id: "g000000000000001", name: "Zeta" }, { id: "g000000000000002", name: "Alpha" }];
  const last = new Map([["g000000000000001", { created: 10 }], ["g000000000000002", null]]);
  const threads = new Map([["g000000000000002", [{ target: T1, last: msg(T1, 20) }, { target: T2, last: msg(T2, 5) }]]]);
  const rows = chatEntries(gs, last, threads).map((r) => `${r.kind}:${r.group.name}${r.thread ? ":" + r.thread.target : ""}`);
  assert.deepEqual(rows, [`item:Alpha:${T1}`, "board:Zeta", `item:Alpha:${T2}`, "board:Alpha"]);
  assert.deepEqual(chatEntries(gs, last, null).map((r) => r.kind + r.group.name), ["boardZeta", "boardAlpha"]);
  assert.deepEqual(chatEntries(null, null, null), []);
});

test("GET /v1/groups/:id/threads on a local Worker", async () => {
  const g = (await call("/v1/groups", { method: "POST", key: A, body: { name: "Thread crew", member: "Ane" } })).body;
  assert.ok(g.id);
  assert.equal((await call(`/v1/groups/${g.id}/members`, { method: "POST", key: B, body: { secret: g.secret, name: "Bo" } })).status, 200);
  assert.deepEqual((await call(`/v1/groups/${g.id}/threads`, { key: A })).body, { threads: [] });
  assert.equal((await call(`/v1/groups/${g.id}/threads`, { key: C })).status, 403); // not a member
  assert.equal((await call(`/v1/groups/${g.id}/threads`)).status, 401);

  const flow = { name: "Thread flow", desc: "", type: "flow", level: 2, steps: ["front-bird", "throne"], by: "Ane", lang: "en" };
  const fig = { kind: "fig", name: "Quiet fig", desc: "", cat: "lbase", level: 1, by: "Ane", lang: "en" };
  const it1 = (await call(`/v1/groups/${g.id}/items`, { method: "POST", key: A, body: flow })).body.id;
  await sleep(1600);
  const it2 = (await call(`/v1/groups/${g.id}/items`, { method: "POST", key: A, body: fig })).body.id;
  assert.ok(it1 && it2);

  const say = async (key, target, text) => { const r = await call(`/v1/groups/${g.id}/messages`, { method: "POST", key, body: { target, text } }); assert.equal(r.status, 201); await sleep(1100); return r.body; };
  await say(B, it1, "Nice one");
  await say(B, it1, "Where do the hands go?");
  const mine = await say(A, it1, "On the hips");
  await say(B, "", "Board only"); // the board is not a thread

  const a = cleanThreads((await call(`/v1/groups/${g.id}/threads`, { key: A })).body);
  assert.equal(a.length, 1); // the figure has no comments
  assert.equal(a[0].target, it1);
  assert.equal(a[0].count, 3);
  assert.equal(a[0].last.id, mine.id);
  assert.equal(a[0].last.mine, true);
  assert.equal(a[0].last.name, "Ane");
  assert.equal(a[0].others.length, 2);
  assert.ok(a[0].others[0] >= a[0].others[1]); // newest first
  assert.equal(threadUnread(a[0], 0), 2);
  assert.equal(threadUnread(a[0], a[0].others[0]), 0);
  const b = cleanThreads((await call(`/v1/groups/${g.id}/threads`, { key: B })).body);
  assert.equal(b[0].others.length, 1); // only Ane's comment is from someone else for Bo
  assert.equal(b[0].last.mine, false);

  // A comment on the figure brings it to the top.
  await say(B, it2, "Love it");
  const again = cleanThreads((await call(`/v1/groups/${g.id}/threads`, { key: A })).body);
  assert.deepEqual(again.map((x) => x.target), [it2, it1]);

  // Unsharing an item removes its comments, and so its thread.
  assert.equal((await call(`/v1/groups/${g.id}/items/${it1}`, { method: "DELETE", key: A })).status, 200);
  assert.deepEqual(cleanThreads((await call(`/v1/groups/${g.id}/threads`, { key: A })).body).map((x) => x.target), [it2]);
});
