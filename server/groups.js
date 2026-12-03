// AcroLog groups (practice crews), step 1: create a group, join it with the invite link, see its members, leave.
// Routed from worker.js. Nothing is public: every route needs your sync key (Bearer), and reading a group needs
// membership. Validation shared with the app: src/groupcheck.js.
//
//   GET    /v1/groups                       → { groups: [{ id, name, role, count }] }   the groups you are in
//   POST   /v1/groups          { name, member }  → { id, secret, created }            create (you are its owner)
//   GET    /v1/groups/:id                   → { id, name, created, role, members: [{ handle, name, role, joined, me }] }
//   POST   /v1/groups/:id/members { secret, name } → { ok, group }                    join (or rename yourself)
//   DELETE /v1/groups/:id/members/me        → { ok, closed }   leave (your shared items go too); the owner leaving deletes the group
//   GET    /v1/groups/:id/items             → { items: [{ id, ...flow, mine, created, updated }] }   shared in the group
//   POST   /v1/groups/:id/items   body = flow or figure (as community flows) → { id, updated }   share it in the group
//   PUT    /v1/groups/:id/items/:item       → { id, updated }   update (who shared it only)
//   DELETE /v1/groups/:id/items/:item       → { ok }            stop sharing (who shared it, or the group owner)
//
// The invite secret is made here and returned once; only sha256(secret) is stored. Members are stored by sync id
// (first 32 hex chars of sha256(key)), which is never returned: others see a per-group handle instead.
import { GID_RE, GLIMITS, cleanGroupName, cleanMemberName, SECRET_RE, fingerprint } from "../src/groupcheck.js";
import { cleanFlow, CID_RE, LIMITS } from "../src/flowcheck.js";
import { bearer, day, readBody, spend } from "./flows.js";

const MEMBER_WRITES_PER_DAY = 30;
const NETWORK_WRITES_PER_DAY = 300; // a whole class on one wifi can join the same day

const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const newSecret = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function groupsRoute(req, env, url, parts, { json, sha256 }) {
  // parts: ["v1", "groups", id?, "members"?, "me"?]
  const key = bearer(req);
  if (key.length < 20 || key.length > 200) return json({ error: "no_key" }, 401);
  const me = (await sha256(key)).slice(0, 32);
  const ip = "ip:" + (await sha256(day() + ":" + (req.headers.get("CF-Connecting-IP") || "local"))).slice(0, 32);
  const handle = async (gid, member) => (await sha256(gid + ":" + member)).slice(0, 16);
  const canWrite = async () => (await spend(env, me, "group", MEMBER_WRITES_PER_DAY)) && (await spend(env, ip, "group", NETWORK_WRITES_PER_DAY));
  const m = req.method;
  const noStore = { "Cache-Control": "no-store" };

  if (parts.length === 2 && m === "GET") {
    const { results } = await env.DB.prepare(
      `SELECT g.id, g.name, gm.role, (SELECT COUNT(*) FROM group_members c WHERE c.group_id = g.id) AS count
       FROM group_members gm JOIN groups g ON g.id = gm.group_id WHERE gm.member = ? ORDER BY gm.joined LIMIT ${GLIMITS.joined}`).bind(me).all();
    return json({ groups: results }, 200, noStore);
  }

  if (parts.length === 2 && m === "POST") {
    const { body, error } = await readBody(req, GLIMITS.body, json);
    if (error) return error;
    const name = cleanGroupName(body?.name), member = cleanMemberName(body?.member);
    if (!name) return json({ error: "bad_name" }, 400);
    if (!member) return json({ error: "bad_member" }, 400);
    const owned = await env.DB.prepare("SELECT COUNT(*) AS n FROM groups WHERE owner = ?").bind(me).first();
    if ((owned?.n || 0) >= GLIMITS.owned) return json({ error: "too_many" }, 429);
    const joined = await env.DB.prepare("SELECT COUNT(*) AS n FROM group_members WHERE member = ?").bind(me).first();
    if ((joined?.n || 0) >= GLIMITS.joined) return json({ error: "too_many" }, 429);
    if (!(await canWrite())) return json({ error: "slow_down" }, 429);
    const id = "g" + hex(8).slice(0, 15), secret = newSecret(), now = Date.now();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO groups (id, secret_hash, name, owner, created) VALUES (?, ?, ?, ?, ?)").bind(id, await sha256(secret), name, me, now),
      env.DB.prepare("INSERT INTO group_members (group_id, member, name, role, joined) VALUES (?, ?, ?, 'owner', ?)").bind(id, me, member, now)
    ]);
    return json({ id, secret, created: now }, 201);
  }

  const gid = parts[2];
  if (!GID_RE.test(gid || "")) return json({ error: "bad_id" }, 400);
  const group = await env.DB.prepare("SELECT id, secret_hash, name, owner, created FROM groups WHERE id = ?").bind(gid).first();
  if (!group) return json({ error: "not_found" }, 404);
  const mine = await env.DB.prepare("SELECT role FROM group_members WHERE group_id = ? AND member = ?").bind(gid, me).first();

  const view = async (role) => {
    const { results } = await env.DB.prepare(
      `SELECT member, name, role, joined FROM group_members WHERE group_id = ? ORDER BY joined LIMIT ${GLIMITS.members}`).bind(gid).all();
    const members = [];
    for (const r of results) members.push({ handle: await handle(gid, r.member), name: r.name, role: r.role, joined: r.joined, me: r.member === me });
    return { id: gid, name: group.name, created: group.created, role, members };
  };

  if (parts.length === 3 && m === "GET") {
    if (!mine) return json({ error: "not_member" }, 403);
    return json(await view(mine.role), 200, noStore);
  }

  if (parts.length === 4 && parts[3] === "members" && m === "POST") {
    const { body, error } = await readBody(req, GLIMITS.body, json);
    if (error) return error;
    const secret = typeof body?.secret === "string" ? body.secret : "";
    if (!SECRET_RE.test(secret) || (await sha256(secret)) !== group.secret_hash) return json({ error: "bad_secret" }, 403);
    const name = cleanMemberName(body?.name);
    if (!name) return json({ error: "bad_member" }, 400);
    if (!mine) {
      const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM group_members WHERE group_id = ?").bind(gid).first();
      if ((c?.n || 0) >= GLIMITS.members) return json({ error: "full" }, 403);
      const j = await env.DB.prepare("SELECT COUNT(*) AS n FROM group_members WHERE member = ?").bind(me).first();
      if ((j?.n || 0) >= GLIMITS.joined) return json({ error: "too_many" }, 429);
    }
    if (!(await canWrite())) return json({ error: "slow_down" }, 429);
    await env.DB.prepare(`INSERT INTO group_members (group_id, member, name, role, joined) VALUES (?, ?, ?, 'member', ?)
      ON CONFLICT(group_id, member) DO UPDATE SET name = excluded.name`).bind(gid, me, name, Date.now()).run();
    return json({ ok: true, group: await view(mine?.role || "member") });
  }

  if (parts.length === 5 && parts[3] === "members" && parts[4] === "me" && m === "DELETE") {
    if (!mine) return json({ ok: true, closed: false });
    if (group.owner === me) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM group_items WHERE group_id = ?").bind(gid),
        env.DB.prepare("DELETE FROM group_members WHERE group_id = ?").bind(gid),
        env.DB.prepare("DELETE FROM groups WHERE id = ? AND owner = ?").bind(gid, me)
      ]);
      return json({ ok: true, closed: true });
    }
    await env.DB.batch([
      env.DB.prepare("DELETE FROM group_items WHERE group_id = ? AND author = ?").bind(gid, me),
      env.DB.prepare("DELETE FROM group_members WHERE group_id = ? AND member = ?").bind(gid, me)
    ]);
    return json({ ok: true, closed: false });
  }

  // Flows and figures shared only in this group. Members only, like everything else here.
  if (parts[3] === "items") {
    if (!mine) return json({ error: "not_member" }, 403);
    if (parts.length === 4 && m === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT id, author, data, created, updated FROM group_items WHERE group_id = ? ORDER BY updated DESC LIMIT ${GLIMITS.items}`).bind(gid).all();
      return json({ items: results.map((r) => ({ id: r.id, ...JSON.parse(r.data), mine: r.author === me, created: r.created, updated: r.updated })) }, 200, noStore);
    }
    const iid = parts[4];
    if (parts.length === 5 && !CID_RE.test(iid || "")) return json({ error: "bad_id" }, 400);
    const row = iid ? await env.DB.prepare("SELECT author FROM group_items WHERE group_id = ? AND id = ?").bind(gid, iid).first() : null;
    if (parts.length === 5 && m === "DELETE") {
      if (!row) return json({ error: "not_found" }, 404);
      if (row.author !== me && mine.role !== "owner") return json({ error: "forbidden" }, 403);
      await env.DB.prepare("DELETE FROM group_items WHERE group_id = ? AND id = ?").bind(gid, iid).run();
      return json({ ok: true });
    }
    if ((parts.length === 4 && m === "POST") || (parts.length === 5 && m === "PUT")) {
      if (iid && !row) return json({ error: "not_found" }, 404);
      if (iid && row.author !== me) return json({ error: "forbidden" }, 403);
      const { body, error } = await readBody(req, LIMITS.body, json);
      if (error) return error;
      let flow;
      try {
        flow = cleanFlow(body);
      } catch (e) {
        return json({ error: e.message || "bad_flow" }, 400);
      }
      if (!iid) {
        const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM group_items WHERE group_id = ?").bind(gid).first();
        if ((c?.n || 0) >= GLIMITS.items) return json({ error: "too_many" }, 429);
      }
      if (!(await canWrite())) return json({ error: "slow_down" }, 429);
      const now = Date.now(), data = JSON.stringify(flow), fp = fingerprint(flow);
      if (iid) {
        await env.DB.prepare("UPDATE group_items SET data = ?, fp = ?, updated = ? WHERE group_id = ? AND id = ? AND author = ?")
          .bind(data, fp, now, gid, iid, me).run();
        return json({ id: iid, updated: now });
      }
      const id = "c" + hex(8).slice(0, 15);
      await env.DB.prepare("INSERT INTO group_items (group_id, id, author, data, fp, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(gid, id, me, data, fp, now, now).run();
      return json({ id, updated: now }, 201);
    }
  }
  return json({ error: "not_found" }, 404);
}
