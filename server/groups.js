// AcroLog groups (practice crews), step 1: create a group, join it with the invite link, see its members, leave.
// Routed from worker.js. Nothing is public: every route needs your sync key (Bearer), and reading a group needs
// membership. Validation shared with the app: src/groupcheck.js.
//
//   GET    /v1/groups                       → { groups: [{ id, name, role, count }] }   the groups you are in
//   POST   /v1/groups          { name, member }  → { id, secret, created }            create (you are its owner)
//   GET    /v1/groups/:id                   → { id, name, created, role, invite, members: [{ handle, name, role, joined, me }] }
//   POST   /v1/groups/:id/members { secret, name } → { ok, group }                    join (or rename yourself)
//   DELETE /v1/groups/:id/members/me        → { ok, closed }   leave (your shared items go too); the owner leaving deletes the group
//   DELETE /v1/groups/:id/members/:handle   → { ok }   the owner removes a member (same clean-up as leaving)
//   POST   /v1/groups/:id/secret            → { ok, secret }   the owner makes a new invite link; old links stop working
//   GET    /v1/groups/:id/items             → { items: [{ id, ...flow, mine, created, updated }] }   shared in the group
//   POST   /v1/groups/:id/items   body = flow or figure (as community flows) → { id, updated }   share it in the group
//   PUT    /v1/groups/:id/items/:item       → { id, updated }   update (who shared it only)
//   DELETE /v1/groups/:id/items/:item       → { ok }            stop sharing (who shared it, or the group owner)
//   GET    /v1/groups/:id/messages?target=&before=&limit= → { messages: [{ id, target, text, name, mine, created }], more, ttl }
//          target "" = the group board, or an item id = comments on it. Last 100, oldest first; `more` = older ones
//          remain. &before=<created>-<id> lists the ones before that message, &limit=1…100 fewer per page.
//   GET    /v1/groups/:id/threads          → { threads: [{ target, last, others, count }] }   shared items with comments,
//          newest first (at most 50): the newest comment, the times of the newest 50 written by others, and how many
//   POST   /v1/groups/:id/messages { target, text } → { id, created }   (text ≤ 500 chars)
//   DELETE /v1/groups/:id/messages/:msg     → { ok }            (who wrote it, or the group owner)
//   PUT    /v1/groups/:id/progress  body = progress snapshot → { ok, updated }   show your progress to this group
//   DELETE /v1/groups/:id/progress  → { ok }   stop showing it (your snapshot is deleted when no group shows it)
//   GET    /v1/groups/:id/progress  → { progress: [{ handle, name, me, snap, updated }] }   members who show theirs
//   PUT    /v1/groups/progress      body = progress snapshot → { ok, updated, groups }   update it everywhere you show it
// A progress snapshot is the friend-link snapshot (src/social.js) without the sync id and recent sessions (the server
// drops both). One per member, at most one upload every 10 s.
// Messages are deleted 30 days after they were written: here on every messages call of the group, and for all
// groups by the daily cron trigger (worker.js scheduled). Shared items are not affected.
//
// The invite secret is made here and returned once; only sha256(secret) is stored. Members are stored by sync id
// (first 32 hex chars of sha256(key)), which is never returned: others see a per-group handle instead.
import { GID_RE, HANDLE_RE, GLIMITS, cleanGroupName, cleanMemberName, SECRET_RE, fingerprint, MID_RE, MSG, cleanMsgText, okTarget, parseBefore, msgLimit, PROG, groupSnap, THREADS } from "../src/groupcheck.js";
import { cleanFlow, CID_RE, LIMITS } from "../src/flowcheck.js";
import { bearer, day, readBody, spend } from "./flows.js";

const MEMBER_WRITES_PER_DAY = 30;
const MSGS_PER_DAY = 200, NETWORK_MSGS_PER_DAY = 2000, MIN_MSG_MS = 1000;

// Messages older than 30 days go. No table before migration 0004: then there is nothing to delete.
export const purgeMessages = (env, gid = "") => (gid
  ? env.DB.prepare("DELETE FROM group_messages WHERE group_id = ? AND created < ?").bind(gid, Date.now() - MSG.ttl)
  : env.DB.prepare("DELETE FROM group_messages WHERE created < ?").bind(Date.now() - MSG.ttl)).run().catch(() => {});
const dropMessages = (env, sql, ...args) => env.DB.prepare(sql).bind(...args).run().catch(() => {});
// Shared progress (migration 0005). Before it runs these fail quietly where they are only clean-up.
const dropProgress = async (env, gid, member = "") => {
  await dropMessages(env, member ? "DELETE FROM group_progress WHERE group_id = ? AND member = ?" : "DELETE FROM group_progress WHERE group_id = ?",
    ...(member ? [gid, member] : [gid]));
  await dropMessages(env, "DELETE FROM member_snaps WHERE member NOT IN (SELECT member FROM group_progress)");
};
// Stores your progress snapshot (body already read). → a Response on refusal, or null when saved.
async function saveSnap(env, me, body, json) {
  const snap = groupSnap(body);
  if (!snap) return json({ error: "bad_snap" }, 400);
  const row = await env.DB.prepare("SELECT updated FROM member_snaps WHERE member = ?").bind(me).first();
  const now = Date.now();
  if (row && now - row.updated < PROG.minMs) return json({ error: "slow_down" }, 429);
  await env.DB.prepare(`INSERT INTO member_snaps (member, data, updated) VALUES (?, ?, ?)
    ON CONFLICT(member) DO UPDATE SET data = excluded.data, updated = excluded.updated`).bind(me, JSON.stringify(snap), now).run();
  return null;
}
// A member leaves or is removed: their membership, what they shared and wrote, their progress, and comments on
// items that are gone.
async function dropMember(env, gid, member) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM group_items WHERE group_id = ? AND author = ?").bind(gid, member),
    env.DB.prepare("DELETE FROM group_members WHERE group_id = ? AND member = ?").bind(gid, member)
  ]);
  await dropMessages(env, "DELETE FROM group_messages WHERE group_id = ? AND author = ?", gid, member);
  await dropProgress(env, gid, member);
  await dropMessages(env, "DELETE FROM group_messages WHERE group_id = ? AND target != '' AND target NOT IN (SELECT id FROM group_items WHERE group_id = ?)", gid, gid);
}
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

  // Your shared progress, updated in every group where you show it (no group: nothing to update).
  if (parts.length === 3 && parts[2] === "progress" && m === "PUT") {
    const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM group_progress WHERE member = ?").bind(me).first())?.n || 0;
    if (!n) return json({ error: "not_sharing" }, 409);
    const { body, error } = await readBody(req, PROG.body, json);
    if (error) return error;
    const refused = await saveSnap(env, me, body, json);
    if (refused) return refused;
    return json({ ok: true, groups: n });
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
    // invite: the start of sha256(secret), so a member's app can tell whether its saved link is still the current one.
    return { id: gid, name: group.name, created: group.created, role, invite: String(group.secret_hash).slice(0, 8), members };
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
      await dropMessages(env, "DELETE FROM group_messages WHERE group_id = ?", gid);
      await dropProgress(env, gid);
      return json({ ok: true, closed: true });
    }
    await dropMember(env, gid, me);
    return json({ ok: true, closed: false });
  }

  // The organiser removes a member (by handle). Same clean-up as leaving. They can join again with the invite link
  // until the organiser makes a new one.
  if (parts.length === 5 && parts[3] === "members" && m === "DELETE") {
    if (!mine) return json({ error: "not_member" }, 403);
    if (mine.role !== "owner") return json({ error: "forbidden" }, 403);
    if (!HANDLE_RE.test(parts[4] || "")) return json({ error: "bad_id" }, 400);
    const { results } = await env.DB.prepare("SELECT member FROM group_members WHERE group_id = ? LIMIT ?").bind(gid, GLIMITS.members + 1).all();
    let who = null;
    for (const r of results) if ((await handle(gid, r.member)) === parts[4]) { who = r.member; break; }
    if (!who) return json({ error: "not_found" }, 404);
    if (who === me) return json({ error: "use_leave" }, 400);
    if (!(await canWrite())) return json({ error: "slow_down" }, 429);
    await dropMember(env, gid, who);
    return json({ ok: true });
  }

  // The organiser makes a new invite secret: old links stop working, members stay. Returned once, like on create.
  if (parts.length === 4 && parts[3] === "secret" && m === "POST") {
    if (!mine) return json({ error: "not_member" }, 403);
    if (mine.role !== "owner") return json({ error: "forbidden" }, 403);
    if (!(await canWrite())) return json({ error: "slow_down" }, 429);
    const secret = newSecret();
    await env.DB.prepare("UPDATE groups SET secret_hash = ? WHERE id = ? AND owner = ?").bind(await sha256(secret), gid, me).run();
    return json({ ok: true, secret });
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
      await dropMessages(env, "DELETE FROM group_messages WHERE group_id = ? AND target = ?", gid, iid);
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
  // Shared progress: members who turned it on for this group. Members only.
  if (parts[3] === "progress" && parts.length === 4) {
    if (!mine) return json({ error: "not_member" }, 403);
    if (m === "GET") {
      const { results } = await env.DB.prepare(
        `SELECT gp.member, gm.name, s.data, s.updated FROM group_progress gp
           JOIN group_members gm ON gm.group_id = gp.group_id AND gm.member = gp.member
           JOIN member_snaps s ON s.member = gp.member
         WHERE gp.group_id = ? ORDER BY gm.joined LIMIT ${GLIMITS.members}`).bind(gid).all();
      const progress = [];
      for (const r of results) progress.push({ handle: await handle(gid, r.member), name: r.name, me: r.member === me, snap: JSON.parse(r.data), updated: r.updated });
      return json({ progress }, 200, noStore);
    }
    if (m === "PUT") {
      const { body, error } = await readBody(req, PROG.body, json);
      if (error) return error;
      if (!groupSnap(body)) return json({ error: "bad_snap" }, 400);
      const on = await env.DB.prepare("SELECT 1 AS x FROM group_progress WHERE group_id = ? AND member = ?").bind(gid, me).first();
      if (!on && !(await canWrite())) return json({ error: "slow_down" }, 429);
      const refused = await saveSnap(env, me, body, json);
      // Turning it on in one more group right after an upload: the stored snapshot is a few seconds old, which is fine.
      if (refused && !(on === null && refused.status === 429)) return refused;
      await env.DB.prepare("INSERT OR IGNORE INTO group_progress (group_id, member, since) VALUES (?, ?, ?)").bind(gid, me, Date.now()).run();
      return json({ ok: true });
    }
    if (m === "DELETE") {
      await dropProgress(env, gid, me);
      return json({ ok: true });
    }
  }
  // Comment threads (Chats panel, roadmap §5b): which shared items have comments, with the newest one each.
  if (parts[3] === "threads" && parts.length === 4 && m === "GET") {
    if (!mine) return json({ error: "not_member" }, 403);
    await purgeMessages(env, gid);
    const since = Date.now() - MSG.ttl;
    const { results: heads } = await env.DB.prepare(
      `SELECT target, MAX(created) AS last, COUNT(*) AS n FROM group_messages
         WHERE group_id = ? AND target != '' AND created > ? GROUP BY target ORDER BY last DESC LIMIT ${THREADS.max}`)
      .bind(gid, since).all();
    if (!heads.length) return json({ threads: [] }, 200, noStore);
    const marks = heads.map(() => "?").join(",");
    // The newest THREADS.others comments of each of those threads (one per thread is enough for `last`).
    const { results } = await env.DB.prepare(
      `SELECT * FROM (SELECT g.id, g.target, g.text, g.author, g.created, gm.name,
           ROW_NUMBER() OVER (PARTITION BY g.target ORDER BY g.created DESC, g.id DESC) AS rn
         FROM group_messages g LEFT JOIN group_members gm ON gm.group_id = g.group_id AND gm.member = g.author
         WHERE g.group_id = ? AND g.created > ? AND g.target IN (${marks})) WHERE rn <= ${THREADS.others} ORDER BY target, rn`)
      .bind(gid, since, ...heads.map((h) => h.target)).all();
    const by = new Map(heads.map((h) => [h.target, { target: h.target, last: null, others: [], count: h.n }]));
    for (const r of results) {
      const th = by.get(r.target);
      if (!th) continue;
      if (r.rn === 1) th.last = { id: r.id, target: r.target, text: r.text, name: r.name || "?", mine: r.author === me, created: r.created };
      if (r.author !== me) th.others.push(r.created);
    }
    return json({ threads: [...by.values()].filter((th) => th.last) }, 200, noStore);
  }
  // Messages: the group board and comments on shared items. Members only; gone after 30 days.
  if (parts[3] === "messages") {
    if (!mine) return json({ error: "not_member" }, 403);
    await purgeMessages(env, gid);
    if (parts.length === 4 && m === "GET") {
      const target = url.searchParams.get("target") || "";
      if (!okTarget(target)) return json({ error: "bad_target" }, 400);
      const rawBefore = url.searchParams.get("before") || "";
      const before = parseBefore(rawBefore);
      if (rawBefore && !before) return json({ error: "bad_before" }, 400);
      const limit = msgLimit(url.searchParams.get("limit"));
      // One more than asked for, to tell whether older ones remain.
      const { results } = await env.DB.prepare(
        `SELECT g.id, g.target, g.text, g.author, g.created, gm.name FROM group_messages g
           LEFT JOIN group_members gm ON gm.group_id = g.group_id AND gm.member = g.author
           WHERE g.group_id = ? AND g.target = ? AND g.created > ?
             AND (? = 0 OR g.created < ? OR (g.created = ? AND g.id < ?))
           ORDER BY g.created DESC, g.id DESC LIMIT ${limit + 1}`)
        .bind(gid, target, Date.now() - MSG.ttl, before ? 1 : 0, before?.created ?? 0, before?.created ?? 0, before?.id ?? "").all();
      const more = results.length > limit;
      const page = results.slice(0, limit).reverse();
      return json({ messages: page.map((r) => ({ id: r.id, target: r.target, text: r.text, name: r.name || "?", mine: r.author === me, created: r.created })), more, ttl: MSG.ttl },
        200, noStore);
    }
    if (parts.length === 4 && m === "POST") {
      const { body, error } = await readBody(req, GLIMITS.body * 4, json);
      if (error) return error;
      const text = cleanMsgText(body?.text);
      const target = typeof body?.target === "string" ? body.target : "";
      if (!text) return json({ error: "bad_text" }, 400);
      if (!okTarget(target)) return json({ error: "bad_target" }, 400);
      if (target && !(await env.DB.prepare("SELECT 1 AS x FROM group_items WHERE group_id = ? AND id = ?").bind(gid, target).first())) {
        return json({ error: "not_found" }, 404);
      }
      if (!(await spend(env, me, "msg", MSGS_PER_DAY, MIN_MSG_MS)) || !(await spend(env, ip, "msg", NETWORK_MSGS_PER_DAY))) {
        return json({ error: "slow_down" }, 429);
      }
      const id = "m" + hex(8).slice(0, 15), now = Date.now();
      await env.DB.prepare("INSERT INTO group_messages (group_id, id, target, author, text, created) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(gid, id, target, me, text, now).run();
      return json({ id, created: now }, 201);
    }
    if (parts.length === 5 && m === "DELETE") {
      if (!MID_RE.test(parts[4] || "")) return json({ error: "bad_id" }, 400);
      const row = await env.DB.prepare("SELECT author FROM group_messages WHERE group_id = ? AND id = ?").bind(gid, parts[4]).first();
      if (!row) return json({ error: "not_found" }, 404);
      if (row.author !== me && mine.role !== "owner") return json({ error: "forbidden" }, 403);
      await env.DB.prepare("DELETE FROM group_messages WHERE group_id = ? AND id = ?").bind(gid, parts[4]).run();
      return json({ ok: true });
    }
  }
  return json({ error: "not_found" }, 404);
}
