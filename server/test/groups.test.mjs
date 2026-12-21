// End-to-end test of the groups API against a LOCAL Worker (never the live one). Same setup as flows.test.mjs, plus
// npx wrangler d1 execute acrolog --local --file migrations/0003_groups.sql
// then: node --test test/groups.test.mjs        (BASE=http://127.0.0.1:8787 by default)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cleanGroup, cleanMine, parseInvite, inviteLink, cleanGroupItem, cleanMessage, mergeMine, unreadCount } from "../../src/groupcheck.js";

const BASE = process.env.BASE || "http://127.0.0.1:8787";
if (/workers\.dev|https:/.test(BASE)) throw new Error("Run these tests against a local Worker only.");
const rnd = () => "k" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) + Date.now();
const A = rnd(), B = rnd(), C = rnd();

async function call(path, { method = "GET", key, body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { Origin: "http://localhost:8124", ...(key && { Authorization: "Bearer " + key }), ...(body !== undefined && { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body)
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

let gid, secret;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("needs a key; validates the name", async () => {
  assert.equal((await call("/v1/groups")).status, 401);
  assert.equal((await call("/v1/groups", { method: "POST", body: { name: "x", member: "y" } })).status, 401);
  assert.equal((await call("/v1/groups", { method: "POST", key: A, body: { name: "  ‮ ", member: "Ane" } })).body.error, "bad_name");
  assert.equal((await call("/v1/groups", { method: "POST", key: A, body: { name: "Crew", member: "" } })).body.error, "bad_member");
  assert.equal((await call("/v1/groups", { method: "POST", key: A, body: "{nope" })).body.error, "bad_json");
});

test("create: returns id and secret once; creator is the owner", async () => {
  const r = await call("/v1/groups", { method: "POST", key: A, body: { name: "Tuesday <b>jam</b>\n crew", member: "Ane" } });
  assert.equal(r.status, 201);
  ({ id: gid, secret } = r.body);
  assert.match(gid, /^g[0-9a-f]{15}$/);
  assert.match(secret, /^[A-Za-z0-9_-]{32}$/);
  const link = inviteLink("https://example.org/acrolog/", gid, secret);
  assert.deepEqual(parseInvite(link), { id: gid, secret });
  const g = await call("/v1/groups/" + gid, { key: A });
  assert.equal(g.status, 200);
  const c = cleanGroup(g.body);
  assert.equal(c.name, "Tuesday <b>jam</b> crew"); // cleaned to one line; escaped by the app on render
  assert.equal(c.role, "owner");
  assert.equal(c.members.length, 1);
  assert.equal(c.members[0].me, true);
  assert.ok(!JSON.stringify(g.body).includes(A) && !("owner" in g.body) && !("secret_hash" in g.body));
});

test("non-members can't read; wrong secret can't join", async () => {
  assert.equal((await call("/v1/groups/" + gid, { key: B })).status, 403);
  assert.equal((await call(`/v1/groups/${gid}/members`, { method: "POST", key: B, body: { secret: "x".repeat(32), name: "Bo" } })).body.error, "bad_secret");
  assert.equal((await call(`/v1/groups/g000000000000000/members`, { method: "POST", key: B, body: { secret, name: "Bo" } })).status, 404);
  assert.equal((await call("/v1/groups/nope", { key: B })).status, 400);
});

test("join with the secret, rename by joining again, list my groups", async () => {
  const j = await call(`/v1/groups/${gid}/members`, { method: "POST", key: B, body: { secret, name: "Bo" } });
  assert.equal(j.status, 200);
  assert.equal(cleanGroup(j.body.group).members.length, 2);
  await call(`/v1/groups/${gid}/members`, { method: "POST", key: B, body: { secret, name: "Bo B." } });
  const g = cleanGroup((await call("/v1/groups/" + gid, { key: B })).body);
  assert.equal(g.role, "member");
  assert.deepEqual(g.members.map((m) => [m.name, m.role, m.me]), [["Ane", "owner", false], ["Bo B.", "member", true]]);
  const handles = new Set(g.members.map((m) => m.handle));
  assert.equal(handles.size, 2);
  const mine = (await call("/v1/groups", { key: B })).body.groups.map(cleanMine);
  assert.deepEqual(mine, [{ id: gid, name: g.name, role: "member", count: 2 }]);
});

test("items: shared only with members; only the author can take one to the community", async () => {
  const flow = { name: "Crew <b>secret</b> flow", desc: "Ours", type: "flow", level: 2, steps: ["front-bird", "throne"], video: "https://youtu.be/OooDR1XrtUI", by: "Bo", lang: "en" };
  const r = await call(`/v1/groups/${gid}/items`, { method: "POST", key: B, body: flow });
  assert.equal(r.status, 201);
  const iid = r.body.id;
  assert.match(iid, /^c[0-9a-f]{15}$/);
  assert.equal((await call(`/v1/groups/${gid}/items`, { key: C })).status, 403); // not a member
  assert.equal((await call(`/v1/groups/${gid}/items`, { method: "POST", key: C, body: flow })).status, 403);
  const a = (await call(`/v1/groups/${gid}/items`, { key: A })).body.items.map(cleanGroupItem);
  assert.equal(a.length, 1);
  assert.equal(a[0].name, "Crew <b>secret</b> flow");
  assert.equal(a[0].mine, false);
  assert.ok(!JSON.stringify(a).includes(B));
  assert.equal((await call(`/v1/groups/${gid}/items`, { key: B })).body.items[0].mine, true);
  // Not in the public community list.
  const pub = (await call("/v1/flows?since=0")).body.flows;
  assert.ok(!pub.some((f) => f.name === flow.name));
  // Someone else can't update it, nor publish the same flow to the community.
  assert.equal((await call(`/v1/groups/${gid}/items/${iid}`, { method: "PUT", key: A, body: { ...flow, desc: "x" } })).status, 403);
  const leak = await call("/v1/flows", { method: "POST", key: A, body: { ...flow, name: "crew <B>secret</B>  FLOW", by: "Ane" } });
  assert.deepEqual([leak.status, leak.body.error], [403, "group_only"]);
  // The author can update it and publish it.
  assert.equal((await call(`/v1/groups/${gid}/items/${iid}`, { method: "PUT", key: B, body: { ...flow, desc: "Updated" } })).status, 200);
  assert.equal((await call(`/v1/groups/${gid}/items`, { key: A })).body.items[0].desc, "Updated");
  const own = await call("/v1/flows", { method: "POST", key: B, body: flow });
  assert.equal(own.status, 201);
  await sleep(1600);
  assert.equal((await call(`/v1/flows/${own.body.id}`, { method: "DELETE", key: B })).status, 200);
  // Bad input and other people's items.
  assert.equal((await call(`/v1/groups/${gid}/items`, { method: "POST", key: B, body: { ...flow, steps: ["nope"] } })).status, 400);
  assert.equal((await call(`/v1/groups/${gid}/items/c000000000000000`, { method: "DELETE", key: B })).status, 404);
  // The owner can remove any item; others only their own.
  const r2 = await call(`/v1/groups/${gid}/items`, { method: "POST", key: B, body: { kind: "fig", name: "Crew figure", cat: "standing", level: 1, by: "Bo" } });
  assert.equal(r2.status, 201);
  assert.equal((await call(`/v1/groups/${gid}/items/${r2.body.id}`, { method: "DELETE", key: A })).status, 200);
  assert.equal((await call(`/v1/groups/${gid}/items`, { key: B })).body.items.length, 1);
  // A member leaving takes their items along.
  await call(`/v1/groups/${gid}/members`, { method: "POST", key: C, body: { secret, name: "Cai" } });
  await call(`/v1/groups/${gid}/items`, { method: "POST", key: C, body: { ...flow, name: "Cai flow" } });
  assert.equal((await call(`/v1/groups/${gid}/items`, { key: A })).body.items.length, 2);
  await call(`/v1/groups/${gid}/members/me`, { method: "DELETE", key: C });
  assert.deepEqual((await call(`/v1/groups/${gid}/items`, { key: A })).body.items.map((i) => i.name), [flow.name]);
});

test("the organiser removes a member and makes a new invite link", async () => {
  const join = (key, sec, name) => call(`/v1/groups/${gid}/members`, { method: "POST", key, body: { secret: sec, name } });
  assert.equal((await join(C, secret, "Cai")).status, 200);
  await call(`/v1/groups/${gid}/items`, { method: "POST", key: C, body: { kind: "fig", name: "Cai figure", cat: "standing", level: 1, by: "Cai" } });
  assert.equal((await call(`/v1/groups/${gid}/messages`, { method: "POST", key: C, body: { target: "", text: "hi from Cai" } })).status, 201);
  const g = cleanGroup((await call("/v1/groups/" + gid, { key: A })).body);
  const cai = g.members.find((m) => m.name === "Cai"), ane = g.members.find((m) => m.me);
  assert.equal(g.invite, createHash("sha256").update(secret).digest("hex").slice(0, 8));
  // Only the organiser; not yourself; only real handles.
  assert.equal((await call(`/v1/groups/${gid}/members/${cai.handle}`, { method: "DELETE", key: B })).status, 403);
  assert.equal((await call(`/v1/groups/${gid}/members/${ane.handle}`, { method: "DELETE", key: A })).body.error, "use_leave");
  assert.equal((await call(`/v1/groups/${gid}/members/zz`, { method: "DELETE", key: A })).status, 400);
  assert.equal((await call(`/v1/groups/${gid}/members/0123456789abcdef`, { method: "DELETE", key: A })).status, 404);
  const r = await call(`/v1/groups/${gid}/members/${cai.handle}`, { method: "DELETE", key: A });
  assert.deepEqual([r.status, r.body], [200, { ok: true }]);
  assert.equal((await call("/v1/groups/" + gid, { key: C })).status, 403);
  assert.ok(!(await call(`/v1/groups/${gid}/items`, { key: A })).body.items.some((i) => i.name === "Cai figure"));
  assert.ok(!(await call(`/v1/groups/${gid}/messages`, { key: A })).body.messages.some((x) => x.text === "hi from Cai"));
  assert.equal(cleanGroup((await call("/v1/groups/" + gid, { key: A })).body).members.length, 2);
  // New invite secret: organiser only; the old link stops working, members stay.
  assert.equal((await call(`/v1/groups/${gid}/secret`, { method: "POST", key: B })).status, 403);
  assert.equal((await call(`/v1/groups/${gid}/secret`, { method: "POST", key: C })).status, 403);
  const n = await call(`/v1/groups/${gid}/secret`, { method: "POST", key: A });
  assert.equal(n.status, 200);
  assert.match(n.body.secret, /^[A-Za-z0-9_-]{32}$/);
  assert.notEqual(n.body.secret, secret);
  assert.equal((await join(C, secret, "Cai")).body.error, "bad_secret");
  const gb = cleanGroup((await call("/v1/groups/" + gid, { key: B })).body);
  assert.equal(gb.members.length, 2); // Bo is still in
  assert.equal(gb.invite, createHash("sha256").update(n.body.secret).digest("hex").slice(0, 8));
  secret = n.body.secret;
  assert.equal((await join(C, secret, "Cai")).status, 200); // the new link works
  await call(`/v1/groups/${gid}/members/me`, { method: "DELETE", key: C });
});

test("a member leaves; the owner leaving closes the group", async () => {
  await call(`/v1/groups/${gid}/members`, { method: "POST", key: C, body: { secret, name: "Cai" } });
  const l = await call(`/v1/groups/${gid}/members/me`, { method: "DELETE", key: C });
  assert.deepEqual(l.body, { ok: true, closed: false });
  assert.equal((await call("/v1/groups/" + gid, { key: C })).status, 403);
  const o = await call(`/v1/groups/${gid}/members/me`, { method: "DELETE", key: A });
  assert.deepEqual(o.body, { ok: true, closed: true });
  assert.equal((await call("/v1/groups/" + gid, { key: B })).status, 404);
  assert.deepEqual((await call("/v1/groups", { key: B })).body.groups, []);
});

test("cleanGroup and parseInvite reject junk", () => {
  assert.equal(cleanGroup({ id: "g1", name: "x", created: 1 }), null);
  assert.equal(cleanGroup({ id: "g0123456789abcde", name: "x", created: 9e15 }), null);
  const g = cleanGroup({ id: "g0123456789abcde", name: "x", created: 5, role: "admin", members: [{ handle: "zz" }, { handle: "0123456789abcdef", name: "‮", joined: 9e99, me: "yes" }] });
  assert.deepEqual(g.members, [{ handle: "0123456789abcdef", name: "?", role: "member", joined: 5, me: false }]);
  assert.equal(g.role, "member");
  assert.equal(parseInvite("#join=g0123456789abcde.short"), null);
  assert.equal(parseInvite("#join=g0123456789abcde." + "a".repeat(33)), null);
});

test("checking groups on open: closed or removed groups are gone, new board messages are counted (roadmap §1c)", async () => {
  const D = rnd(), E = rnd();
  const mine = async (key) => (await call("/v1/groups", { key })).body.groups.map(cleanMine).filter(Boolean);
  const make = async (name) => (await call("/v1/groups", { method: "POST", key: D, body: { name, member: "Dani" } })).body;
  const g1 = await make("Stays"), g2 = await make("Closes");
  for (const g of [g1, g2]) assert.equal((await call(`/v1/groups/${g.id}/members`, { method: "POST", key: E, body: { secret: g.secret, name: "Eki" } })).status, 200);
  // What Eki's phone saved when joining (plus one group it never knew about on the server).
  const saved = [g1, g2].map((g) => ({ id: g.id, secret: g.secret, name: "old name", role: "member", count: 1, old: false }));
  let m = mergeMine(saved, await mine(E));
  assert.deepEqual(m.gone, []);
  assert.deepEqual(m.groups.map((g) => [g.name, g.count, g.secret]), [["Stays", 2, g1.secret], ["Closes", 2, g2.secret]]);
  // The board: Dani writes twice, Eki once; Eki has seen nothing yet, then the first one.
  await call(`/v1/groups/${g1.id}/messages`, { method: "POST", key: D, body: { text: "one" } });
  await call(`/v1/groups/${g1.id}/messages`, { method: "POST", key: E, body: { text: "mine" } });
  await sleep(1600);
  await call(`/v1/groups/${g1.id}/messages`, { method: "POST", key: D, body: { text: "two" } });
  const board = (await call(`/v1/groups/${g1.id}/messages`, { key: E })).body.messages.map(cleanMessage);
  assert.equal(board.length, 3);
  assert.equal(unreadCount(board, 0), 2);
  assert.equal(unreadCount(board, board.find((x) => x.text === "one").created), 1);
  assert.equal(unreadCount(board, Math.max(...board.map((x) => x.created))), 0);
  // Dani closes one group: Eki's next check drops it and keeps the other.
  assert.equal((await call(`/v1/groups/${g2.id}/members/me`, { method: "DELETE", key: D })).body.closed, true);
  m = mergeMine(m.groups, await mine(E));
  assert.deepEqual(m.gone, [{ id: g2.id, name: "Closes" }]);
  assert.deepEqual(m.groups.map((g) => g.id), [g1.id]);
  // Dani removes Eki from the other one: nothing left.
  const eki = cleanGroup((await call("/v1/groups/" + g1.id, { key: D })).body).members.find((x) => !x.me);
  assert.equal((await call(`/v1/groups/${g1.id}/members/${eki.handle}`, { method: "DELETE", key: D })).status, 200);
  m = mergeMine(m.groups, await mine(E));
  assert.deepEqual([m.groups, m.gone.map((g) => g.id)], [[], [g1.id]]);
  await call(`/v1/groups/${g1.id}/members/me`, { method: "DELETE", key: D });
});

test("mergeMine and unreadCount ignore junk", () => {
  const id = "g0123456789abcde";
  assert.deepEqual(mergeMine(null, null), { groups: [], gone: [] });
  assert.deepEqual(mergeMine([null, { id: "nope" }, { id, name: "a", secret: "s" }], [{ id: "x" }, null]), { groups: [], gone: [{ id, name: "a" }] });
  assert.deepEqual(mergeMine([{ id, name: "a", secret: "s", role: "member", count: 3 }], [{ id, name: "", role: "", count: 0 }]).groups,
    [{ id, name: "a", secret: "s", role: "member", count: 3 }]);
  assert.equal(unreadCount(null, 5), 0);
  assert.equal(unreadCount([null, { created: "x" }, { created: 9 }, { created: 9, mine: true }], "junk"), 1);
});
