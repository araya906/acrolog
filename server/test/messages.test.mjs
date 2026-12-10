// End-to-end test of group messages (board + comments) against a LOCAL Worker (never the live one).
// Setup as in flows.test.mjs, plus migrations 0003 and 0004 applied with --local; run from server/:
// node --test test/messages.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { cleanMessage, MSG } from "../../src/groupcheck.js";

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
