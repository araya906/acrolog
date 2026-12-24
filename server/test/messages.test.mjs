// End-to-end test of group messages (board + comments) against a LOCAL Worker (never the live one).
// Setup as in flows.test.mjs, plus migrations 0003 and 0004 applied with --local; run from server/:
// node --test test/messages.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { cleanMessage, MSG, msgCursor, parseBefore, msgLimit, mergeOlder, cardText, parseCard, parseSee, okRef } from "../../src/groupcheck.js";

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
let gid, secret, iid;
const board = (key) => call(`/v1/groups/${gid}/messages`, { key });

test("setup: a group with two members and a shared flow", async () => {
  ({ id: gid, secret } = (await call("/v1/groups", { method: "POST", key: A, body: { name: "Msg crew", member: "Ane" } })).body);
  assert.equal((await call(`/v1/groups/${gid}/members`, { method: "POST", key: B, body: { secret, name: "Bo" } })).status, 200);
  iid = (await call(`/v1/groups/${gid}/items`, { method: "POST", key: A, body: { name: "Commented flow", type: "flow", level: 1, steps: ["front-bird"] } })).body.id;
  assert.ok(iid);
});

test("board: members write and read; others can't", async () => {
  const r = await call(`/v1/groups/${gid}/messages`, { method: "POST", key: B, body: { text: "Jam on <b>Sunday</b>?\n\n\n\nBring mats‮" } });
  assert.equal(r.status, 201);
  assert.equal((await call(`/v1/groups/${gid}/messages`, { method: "POST", key: C, body: { text: "hi" } })).status, 403);
  assert.equal((await board(C)).status, 403);
  const list = (await board(A)).body;
  assert.equal(list.ttl, MSG.ttl);
  const m = list.messages.map(cleanMessage);
  assert.deepEqual(m.map((x) => [x.name, x.text, x.mine]), [["Bo", "Jam on <b>Sunday</b>?\n\nBring mats", false]]);
  assert.ok(!JSON.stringify(list).includes(B));
  assert.equal((await call(`/v1/groups/${gid}/messages`, { method: "POST", key: B, body: { text: "   " } })).body.error, "bad_text");
  assert.equal((await call(`/v1/groups/${gid}/messages`, { method: "POST", key: B, body: { text: "x".repeat(900) } })).status, 429); // too soon after the last
  await sleep(1100);
  const long = await call(`/v1/groups/${gid}/messages`, { method: "POST", key: B, body: { text: "x".repeat(900) } });
  assert.equal(long.status, 201);
  assert.equal((await board(B)).body.messages.at(-1).text.length, 500);
});

test("comments: only on items shared in the group, listed per item", async () => {
  assert.equal((await call(`/v1/groups/${gid}/messages`, { method: "POST", key: A, body: { target: "c000000000000000", text: "?" } })).status, 404);
  assert.equal((await call(`/v1/groups/${gid}/messages`, { method: "POST", key: A, body: { target: "nope", text: "?" } })).status, 400);
  assert.equal((await call(`/v1/groups/${gid}/messages`, { method: "POST", key: A, body: { target: iid, text: "Grip at the wrist" } })).status, 201);
  const c = (await call(`/v1/groups/${gid}/messages?target=${iid}`, { key: B })).body.messages;
  assert.deepEqual(c.map((x) => x.text), ["Grip at the wrist"]);
  assert.ok(!(await board(B)).body.messages.some((x) => x.text === "Grip at the wrist"));
});

test("delete: own message, or any as the organiser; stop sharing drops the comments", async () => {
  const [first, second] = (await board(A)).body.messages;
  assert.equal((await call(`/v1/groups/${gid}/messages/${first.id}`, { method: "DELETE", key: C })).status, 403);
  await call(`/v1/groups/${gid}/members`, { method: "POST", key: C, body: { secret, name: "Cai" } });
  assert.equal((await call(`/v1/groups/${gid}/messages/${first.id}`, { method: "DELETE", key: C })).status, 403); // not theirs
  assert.equal((await call(`/v1/groups/${gid}/messages/${first.id}`, { method: "DELETE", key: B })).status, 200); // author
  assert.equal((await call(`/v1/groups/${gid}/messages/${second.id}`, { method: "DELETE", key: A })).status, 200); // organiser
  assert.deepEqual((await board(A)).body.messages, []);
  assert.equal((await call(`/v1/groups/${gid}/items/${iid}`, { method: "DELETE", key: A })).status, 200);
  assert.equal((await call(`/v1/groups/${gid}/messages?target=${iid}`, { key: A })).body.messages.length, 0);
});

test("messages older than 30 days are deleted; shared items are not", async () => {
  const old = Date.now() - MSG.ttl - 60000;
  // A fresh id per run, so a row left behind by an interrupted run cannot break the count below.
  const oldId = "mold" + Date.now().toString(16).padStart(11, "0") + Math.floor(Math.random() * 256).toString(16).padStart(2, "0");
  const keep = (await call(`/v1/groups/${gid}/items`, { method: "POST", key: A, body: { name: "Old but kept", type: "flow", level: 1, steps: ["throne"] } })).body.id;
  execSync(`npx wrangler d1 execute acrolog --local --command "INSERT INTO group_messages (group_id, id, target, author, text, created) VALUES ('${gid}', '${oldId}', '', 'x', 'from last month', ${old})"`,
    { cwd: new URL("..", import.meta.url), stdio: "ignore" });
  const count = () => JSON.parse(execSync(`npx wrangler d1 execute acrolog --local --json --command "SELECT COUNT(*) AS n FROM group_messages WHERE id = '${oldId}'"`,
    { cwd: new URL("..", import.meta.url) }).toString())[0].results[0].n;
  assert.equal(count(), 1);
  assert.deepEqual((await board(A)).body.messages, []); // the read deletes it first
  assert.equal(count(), 0);
  assert.ok((await call(`/v1/groups/${gid}/items`, { key: B })).body.items.some((i) => i.id === keep));
});

test("leaving removes your messages; closing removes all", async () => {
  await sleep(1100);
  await call(`/v1/groups/${gid}/messages`, { method: "POST", key: B, body: { text: "bye" } });
  await call(`/v1/groups/${gid}/messages`, { method: "POST", key: A, body: { text: "see you" } });
  await call(`/v1/groups/${gid}/members/me`, { method: "DELETE", key: B });
  assert.deepEqual((await board(A)).body.messages.map((m) => m.text), ["see you"]);
  await call(`/v1/groups/${gid}/members/me`, { method: "DELETE", key: A });
  const left = JSON.parse(execSync(`npx wrangler d1 execute acrolog --local --json --command "SELECT COUNT(*) AS n FROM group_messages WHERE group_id = '${gid}'"`,
    { cwd: new URL("..", import.meta.url) }).toString())[0].results[0].n;
  assert.equal(left, 0);
});

test("cleanMessage rejects junk", () => {
  assert.equal(cleanMessage({ id: "x", text: "a", created: 1 }), null);
  assert.equal(cleanMessage({ id: "m0123456789abcde", text: "‮ ", created: 1 }), null);
  assert.equal(cleanMessage({ id: "m0123456789abcde", text: "a", created: 9e15 }), null);
  assert.equal(cleanMessage({ id: "m0123456789abcde", target: "zz", text: "a", created: 1 }), null);
});

test("older messages: before= and limit= page back in time, `more` says when to stop", async () => {
  const D = rnd(), E = rnd();
  const g = (await call("/v1/groups", { method: "POST", key: D, body: { name: "Paging crew", member: "Dani" } })).body;
  assert.equal((await call(`/v1/groups/${g.id}/members`, { method: "POST", key: E, body: { secret: g.secret, name: "Eli" } })).status, 200);
  const post = async (key, text) => assert.equal((await call(`/v1/groups/${g.id}/messages`, { method: "POST", key, body: { text } })).status, 201);
  await post(D, "one"); await post(E, "two"); await sleep(1100);
  await post(D, "three"); await post(E, "four"); await sleep(1100);
  await post(D, "five");
  // Two more written in the same millisecond: the id breaks the tie, so none is skipped or repeated.
  const same = Date.now() + 5000, ids = ["m" + "0".repeat(14) + "1", "m" + "0".repeat(14) + "2"];
  execSync(`npx wrangler d1 execute acrolog --local --command "INSERT INTO group_messages (group_id, id, target, author, text, created) VALUES ('${g.id}', '${ids[0]}', '', 'x', 'six', ${same}), ('${g.id}', '${ids[1]}', '', 'x', 'seven', ${same})"`,
    { cwd: new URL("..", import.meta.url), stdio: "ignore" });
  const page = async (q) => (await call(`/v1/groups/${g.id}/messages?${q}`, { key: E })).body;
  const all = await page("");
  assert.deepEqual(all.messages.map((m) => m.text), ["one", "two", "three", "four", "five", "six", "seven"]);
  assert.equal(all.more, false);
  let seen = [], p = await page("limit=1"), cur;
  assert.deepEqual(p.messages.map((m) => m.text), ["seven"]);
  assert.equal(p.more, true);
  while (p.messages.length) {
    seen = [...p.messages.map((m) => m.text), ...seen];
    cur = msgCursor(p.messages[0]);
    if (!p.more) break;
    p = await page(`limit=3&before=${cur}`);
  }
  assert.deepEqual(seen, ["one", "two", "three", "four", "five", "six", "seven"]);
  assert.equal(p.more, false);
  assert.deepEqual((await page(`before=${cur}`)).messages, []); // nothing before the first
  assert.equal((await call(`/v1/groups/${g.id}/messages?before=123`, { key: E })).status, 400);
  assert.equal((await call(`/v1/groups/${g.id}/messages?before=1-m0000000000000zz`, { key: E })).status, 400);
  assert.equal((await page("limit=0")).messages.length, 7); // out of range → the default page
  assert.equal((await call(`/v1/groups/${g.id}/messages?before=${cur}`, { key: rnd() })).status, 403);
  await call(`/v1/groups/${g.id}/members/me`, { method: "DELETE", key: D });
});

test("paging helpers", () => {
  const m = { id: "m0123456789abcde", created: 1766361600000 };
  assert.deepEqual(parseBefore(msgCursor(m)), { created: m.created, id: m.id });
  for (const v of ["", "1766361600000", "x-m0123456789abcde", "0-m0123456789abcde", "1-m0123456789ABCDE", null, 5]) assert.equal(parseBefore(v), null);
  assert.equal(msgLimit("20"), 20);
  for (const v of [null, "", "0", "101", "2.5", "-3", "abc"]) assert.equal(msgLimit(v), MSG.page);
  const a = (id, created) => ({ id, created });
  const merged = mergeOlder([a("m3", 3), a("m4", 4)], [a("m1", 1), a("m3", 3), a("m2", 2), null]);
  assert.deepEqual(merged.map((x) => x.id), ["m1", "m2", "m3", "m4"]);
  assert.deepEqual(mergeOlder([a("m3", 3)], [a("m1", 1), a("m2", 2)], 2).map((x) => x.id), ["m2", "m3"]);
});

test("cards: a flow or figure posted on the board comes back intact (roadmap §4)", async () => {
  const D = rnd(), E = rnd();
  const g = (await call("/v1/groups", { method: "POST", key: D, body: { name: "Card crew", member: "Dani" } })).body;
  assert.equal((await call(`/v1/groups/${g.id}/members`, { method: "POST", key: E, body: { secret: g.secret, name: "Eli" } })).status, 200);
  const it = (await call(`/v1/groups/${g.id}/items`, { method: "POST", key: D, body: { name: "Crew flow", type: "flow", level: 2, steps: ["front-bird", "throne"] } })).body.id;
  const base = "https://araya906.github.io/acrolog/";
  const builtin = cardText("Throne  <b>", base, "throne"), shared = cardText("Crew flow", base, it);
  assert.equal((await call(`/v1/groups/${g.id}/messages`, { method: "POST", key: D, body: { text: builtin } })).status, 201);
  await sleep(1100);
  assert.equal((await call(`/v1/groups/${g.id}/messages`, { method: "POST", key: D, body: { text: shared } })).status, 201);
  const list = (await call(`/v1/groups/${g.id}/messages`, { key: E })).body.messages.map(cleanMessage);
  assert.deepEqual(list.map((m) => parseCard(m.text)), [{ label: "Throne <b>", ref: "throne" }, { label: "Crew flow", ref: it }]);
  await call(`/v1/groups/${g.id}`, { method: "DELETE", key: D });
});

test("card helpers", () => {
  const base = "https://araya906.github.io/acrolog/";
  assert.equal(cardText("Star", base, "star"), "Star\nhttps://araya906.github.io/acrolog/#see=star");
  assert.equal(cardText("  ", base, "c0123456789abcde"), "?\nhttps://araya906.github.io/acrolog/#see=c0123456789abcde");
  assert.equal(cardText("x".repeat(90), base, "star").split("\n")[0].length, 60);
  for (const r of ["", "Star", "star--x", "-star", "a/b", "star_x", "a-b-c-d-e-f-g-h-i", "x".repeat(61), null, 5]) {
    assert.equal(okRef(r), false, String(r));
    assert.equal(cardText("Star", base, r), "");
  }
  assert.equal(parseCard("Star\nhttp://localhost:8124/#see=star").ref, "star");
  for (const t of ["Star", "Star\nhttps://x.org/#see=Star", "Star\nhttps://x.org/#see=star extra", "Hi\nStar\nhttps://x.org/#see=star",
    "Star\njavascript:alert(1)#see=star", "\nhttps://x.org/#see=star", "Star\nhttps://x.org/#see=star\n", null]) assert.equal(parseCard(t), null, String(t));
  assert.equal(parseSee("#see=front-bird"), "front-bird");
  assert.equal(parseSee("#see=c0123456789abcde"), "c0123456789abcde");
  for (const h of ["#see=", "#see=Star", "#see=star&x=1", "#figures", "", null]) assert.equal(parseSee(h), "");
});
