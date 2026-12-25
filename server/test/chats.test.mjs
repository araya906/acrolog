// Chats panel (roadmap §5): helpers, and the list of conversations built from a LOCAL Worker (never the live one).
// Setup as in flows.test.mjs, plus migrations 0003 and 0004 applied with --local; run from server/:
// node --test test/chats.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanMessage, cardText, chatPreview, chatOrder, unreadCount } from "../../src/groupcheck.js";

const BASE = process.env.BASE || "http://127.0.0.1:8787";
if (/workers\.dev|https:/.test(BASE)) throw new Error("Run these tests against a local Worker only.");
const rnd = () => "k" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) + Date.now();
const A = rnd(), B = rnd();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(path, { method = "GET", key, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { Origin: "http://localhost:8124", ...(key && { Authorization: "Bearer " + key }), ...(body !== undefined && { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const last = (list) => list[list.length - 1] || null;
const board = async (gid, key) => (await call(`/v1/groups/${gid}/messages`, { key })).body.messages.map(cleanMessage).filter(Boolean);

test("chatPreview: one line, cut, cards show their name", () => {
  assert.deepEqual(chatPreview("Jam on Sunday?\n\nBring   mats"), { card: false, text: "Jam on Sunday? Bring mats" });
  assert.deepEqual(chatPreview("x".repeat(100), 10), { card: false, text: "x".repeat(9) + "…" });
  assert.deepEqual(chatPreview(cardText("Throne", "https://araya906.github.io/acrolog/", "throne")), { card: true, text: "Throne" });
  assert.deepEqual(chatPreview(null), { card: false, text: "" });
  assert.deepEqual(chatPreview({ toString: () => "<b>" }), { card: false, text: "" });
  assert.equal(chatPreview("Throne\nhttps://x.example/#see=throne trailing").card, false);
  assert.equal(chatPreview("a".repeat(500), 1e9).text.length, 200);
});

test("chatOrder: newest message first, then the rest by name; junk dropped", () => {
  const gs = [{ id: "g000000000000001", name: "Zeta" }, { id: "g000000000000002", name: "Alpha" }, { id: "g000000000000003", name: "Mid" },
    { id: "nope", name: "Bad" }, null];
  const lastMsg = new Map([["g000000000000001", { created: 10 }], ["g000000000000003", { created: 20 }], ["g000000000000002", null]]);
  assert.deepEqual(chatOrder(gs, lastMsg).map((g) => g.name), ["Mid", "Zeta", "Alpha"]);
  assert.deepEqual(chatOrder(gs, { g000000000000002: { created: 5 } }).map((g) => g.name), ["Alpha", "Mid", "Zeta"]);
  assert.deepEqual(chatOrder(gs, null).map((g) => g.name), ["Alpha", "Mid", "Zeta"]);
  assert.deepEqual(chatOrder("x", null), []);
  assert.equal(gs.length, 5); // not sorted in place
});

test("the list of chats from two groups on a local Worker", async () => {
  const g1 = (await call("/v1/groups", { method: "POST", key: A, body: { name: "Quiet crew", member: "Ane" } })).body;
  const g2 = (await call("/v1/groups", { method: "POST", key: A, body: { name: "Busy crew", member: "Ane" } })).body;
  assert.ok(g1.id && g2.id);
  assert.equal((await call(`/v1/groups/${g2.id}/members`, { method: "POST", key: B, body: { secret: g2.secret, name: "Bo" } })).status, 200);
  assert.equal((await call(`/v1/groups/${g2.id}/messages`, { method: "POST", key: B, body: { text: "Jam on Sunday?\nBring mats" } })).status, 201);
  await sleep(1600);
  assert.equal((await call(`/v1/groups/${g2.id}/messages`, { method: "POST", key: B, body: { text: cardText("Throne", "http://localhost:8124/", "throne") } })).status, 201);

  const lastMsg = new Map([[g1.id, last(await board(g1.id, A))], [g2.id, last(await board(g2.id, A))]]);
  assert.equal(lastMsg.get(g1.id), null);
  const order = chatOrder([{ id: g1.id, name: "Quiet crew" }, { id: g2.id, name: "Busy crew" }], lastMsg);
  assert.deepEqual(order.map((g) => g.name), ["Busy crew", "Quiet crew"]);
  const m = lastMsg.get(g2.id);
  assert.equal(m.name, "Bo");
  assert.equal(m.mine, false);
  assert.deepEqual(chatPreview(m.text), { card: true, text: "Throne" });
  assert.equal(unreadCount(await board(g2.id, A), 0), 2);
  assert.equal(unreadCount(await board(g2.id, A), m.created), 0);
  // The other member sees them as their own.
  assert.ok((await board(g2.id, B)).every((x) => x.mine));
});
