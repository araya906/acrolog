// End-to-end test of shared progress in groups against a LOCAL Worker (never the live one).
// Setup as in flows.test.mjs, plus migrations 0003, 0004 and 0005 applied with --local; run from server/:
// node --test test/progress.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanCrew, groupSnap } from "../../src/groupcheck.js";
import { buildSnap, crewOn } from "../../src/social.js";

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
const snapOf = (name, statuses) => buildSnap({
  me: { id: "p" + name, name, sync: true, sid: "0123456789abcdef0123456789abcdef" },
  roles: ["base", "flyer"],
  progress: new Map(Object.entries(statuses).map(([id, [base, flyer]]) => [id, { id, base, flyer }])),
  sessions: [{ date: "2026-12-01", minutes: 60, items: ["throne"], partners: ["secret partner"] }],
  stats: { sessions: 1, minutes: 60, streak: 1 }, names: [], includeSessions: true
});

let gid, secret, gid2;
const crew = (key, g = gid) => call(`/v1/groups/${g}/progress`, { key });

test("setup: two groups", async () => {
  ({ id: gid, secret } = (await call("/v1/groups", { method: "POST", key: A, body: { name: "Prog crew", member: "Ane" } })).body);
  assert.equal((await call(`/v1/groups/${gid}/members`, { method: "POST", key: B, body: { secret, name: "Bo" } })).status, 200);
  gid2 = (await call("/v1/groups", { method: "POST", key: B, body: { name: "Other crew", member: "Bo" } })).body.id;
  assert.ok(gid && gid2);
});

test("members only; nothing shown until someone turns it on", async () => {
  assert.equal((await crew(C)).status, 403);
  assert.equal((await call(`/v1/groups/${gid}/progress`, { method: "PUT", key: C, body: snapOf("Cai", {}) })).status, 403);
  assert.deepEqual((await crew(A)).body.progress, []);
  assert.equal((await call("/v1/groups/progress", { method: "PUT", key: A, body: snapOf("Ane", {}) })).body.error, "not_sharing");
});

test("show: validated, without sync id or sessions; others see a handle", async () => {
  assert.equal((await call(`/v1/groups/${gid}/progress`, { method: "PUT", key: A, body: { a: "nope" } })).body.error, "bad_snap");
  const r = await call(`/v1/groups/${gid}/progress`, { method: "PUT", key: A, body: snapOf("Ane", { throne: [3, 0], "front-bird": [4, 2] }) });
  assert.equal(r.status, 200);
  const list = (await crew(B)).body;
  const raw = JSON.stringify(list);
  assert.ok(!raw.includes(A) && !raw.includes("0123456789abcdef0123456789abcdef") && !raw.includes("secret partner") && !raw.includes('"rc"'));
  const [ane] = list.progress.map(cleanCrew);
  assert.equal(ane.name, "Ane");
  assert.equal(ane.me, false);
  assert.deepEqual(ane.snap.p.throne, [3, 0, false]);
  assert.equal((await crew(A)).body.progress[0].me, true);
});

test("update everywhere with one upload; at most one every 10 s", async () => {
  assert.equal((await call("/v1/groups/progress", { method: "PUT", key: A, body: snapOf("Ane", { throne: [4, 0] }) })).status, 429);
  const B1 = await call(`/v1/groups/${gid}/progress`, { method: "PUT", key: B, body: snapOf("Bo", { throne: [0, 3] }) });
  assert.equal(B1.status, 200);
  // Turning it on in another group right after an upload still works (the stored snapshot is used).
  assert.equal((await call(`/v1/groups/${gid2}/progress`, { method: "PUT", key: B, body: snapOf("Bo", { throne: [0, 3] }) })).status, 200);
  assert.equal((await crew(B, gid2)).body.progress.length, 1);
  await sleep(10100);
  const up = await call("/v1/groups/progress", { method: "PUT", key: A, body: snapOf("Ane", { throne: [4, 0] }) });
  assert.equal(up.status, 200);
  assert.equal(up.body.groups, 1);
  const p = Object.fromEntries((await crew(B)).body.progress.map(cleanCrew).map((c) => [c.name, c.snap.p.throne]));
  assert.deepEqual(p, { Ane: [4, 0, false], Bo: [0, 3, false] });
  // The crew-wide view in a figure's sheet, as Ane sees it: herself left out.
  const seen = crewOn([{ gid, gname: "Prog crew", list: (await crew(A)).body.progress.map(cleanCrew) }], "throne");
  assert.deepEqual(seen, [{ name: "Bo", base: 0, flyer: 3, best: 3, groups: [{ gid, gname: "Prog crew" }] }]);
});

test("stop showing, leaving and closing remove it", async () => {
  assert.equal((await call(`/v1/groups/${gid}/progress`, { method: "DELETE", key: B })).status, 200);
  assert.deepEqual((await crew(A)).body.progress.map((c) => c.name), ["Ane"]);
  assert.equal((await crew(B, gid2)).body.progress.length, 1); // still shown in the other group
  await call(`/v1/groups/${gid2}/members/me`, { method: "DELETE", key: B }); // owner leaves: group closed
  await sleep(10100);
  assert.equal((await call("/v1/groups/progress", { method: "PUT", key: B, body: snapOf("Bo", {}) })).body.error, "not_sharing");
  await call(`/v1/groups/${gid}/members`, { method: "POST", key: B, body: { secret, name: "Bo" } });
  assert.equal((await call(`/v1/groups/${gid}/progress`, { method: "PUT", key: B, body: snapOf("Bo", {}) })).status, 200);
  await call(`/v1/groups/${gid}/members/me`, { method: "DELETE", key: B });
  assert.deepEqual((await crew(A)).body.progress.map((c) => c.name), ["Ane"]);
  await call(`/v1/groups/${gid}/members/me`, { method: "DELETE", key: A });
  await sleep(10100);
  assert.equal((await call("/v1/groups/progress", { method: "PUT", key: A, body: snapOf("Ane", {}) })).body.error, "not_sharing");
});

test("groupSnap and cleanCrew drop what a group must not see, and reject junk", () => {
  const s = groupSnap(snapOf("Ane", { throne: [3, 0] }));
  assert.equal(s.sy, undefined);
  assert.equal(s.rc, undefined);
  assert.equal(groupSnap([]), null);
  assert.equal(groupSnap({ a: "acrolog", v: 2 }), null);
  const c = cleanCrew({ handle: "0123456789abcdef", name: "<b>x</b>", updated: 1, snap: { ...snapOf("Ane", {}), sy: "f".repeat(32) } });
  assert.equal(c.snap.sy, "");
  assert.deepEqual(c.snap.rc, []);
  assert.equal(c.name, "<b>x</b>"); // escaped when rendered
  assert.equal(cleanCrew({ handle: "zz", updated: 1, snap: s }), null);
  assert.equal(cleanCrew({ handle: "0123456789abcdef", updated: 9e15, snap: s }), null);
  assert.equal(cleanCrew({ handle: "0123456789abcdef", updated: 1, snap: { a: "x" } }), null);
});

test("crewOn: roles they practise, best first, one entry per person across groups, junk ignored", () => {
  const m = (name, p, roles = ["base", "flyer"], me = false) => ({ name, me, snap: { name, roles, p } });
  const crews = [
    { gid: "g1", gname: "Jam", list: [m("Me", { throne: [4, 4] }, undefined, true), m("Ane", { throne: [2, 0] }), m("Bo", { throne: [0, 4] }),
      m("Flyer only", { throne: [4, 1] }, ["flyer"]), m("Zero", { throne: [0, 0] }), m("Other", { star: [3, 3] }), null, { name: "x" }] },
    { gid: "g2", gname: "Class", list: [m("ane", { throne: [2, 0] }), m("Ane", { throne: [3, 0] })] },
    { gid: "g3", gname: "Bad", list: "nope" }
  ];
  const r = crewOn(crews, "throne");
  assert.deepEqual(r.map((x) => [x.name, x.base, x.flyer, x.groups.map((g) => g.gid).join("+")]),
    [["Bo", 0, 4, "g1"], ["Ane", 3, 0, "g2"], ["Ane", 2, 0, "g1+g2"], ["Flyer only", 0, 1, "g1"]]);
  assert.equal(crewOn(crews, "throne", 2).length, 2);
  assert.deepEqual(crewOn(null, "throne"), []);
});
