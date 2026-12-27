// Groups (practice crews): the validator shared by the app (src/groups.js) and the sync Worker (server/groups.js).
// A group has a server-made id and a random invite secret; the invite link is <app>#join=<id>.<secret>.
// Everything here comes from other people: keep only well-formed, bounded values. Pure: no DOM, no storage, no network.
import { cleanLine, cleanListed, cleanPara, CID_RE } from "./flowcheck.js";
import { validateSnap } from "./social.js";

export const GID_RE = /^g[0-9a-f]{15}$/;           // group id (made by the server)
export const SECRET_RE = /^[A-Za-z0-9_-]{32}$/;   // invite secret (24 random bytes, base64url)
export const HANDLE_RE = /^[0-9a-f]{16}$/;        // a member as others see them (not their sync id)
export const INVITE_RE = /^[0-9a-f]{8}$/;         // start of sha256(current invite secret), from GET /v1/groups/:id
export const GLIMITS = { body: 1024, name: 60, member: 40, members: 100, owned: 20, joined: 50, items: 200 };
export const JOIN_KEY = "join=";

export const cleanGroupName = (v) => cleanLine(v, GLIMITS.name);
export const cleanMemberName = (v) => cleanLine(v, GLIMITS.member);

// "…#join=<id>.<secret>" anywhere in a text (an opened link, a pasted message) → { id, secret } or null.
export function parseInvite(text) {
  const m = /[#&?]join=(g[0-9a-f]{15})\.([A-Za-z0-9_-]{32})(?![A-Za-z0-9_-])/.exec(String(text || ""));
  return m ? { id: m[1], secret: m[2] } : null;
}

export const inviteLink = (base, id, secret) => `${base}#${JOIN_KEY}${id}.${secret}`;

const okTime = (t) => Number.isFinite(t) && t > 0 && t <= 8.64e15;
const ROLES = new Set(["owner", "member"]);

// A group as GET /v1/groups/:id returns it → { id, name, created, role, members: [{ handle, name, role, joined, me }], invite }, or null.
// invite is "" when the Worker is older than 2026-12-20.
export function cleanGroup(o) {
  if (!o || !GID_RE.test(o.id || "")) return null;
  const name = cleanGroupName(o.name);
  const created = Number(o.created);
  if (!name || !okTime(created)) return null;
  const members = (Array.isArray(o.members) ? o.members : []).slice(0, GLIMITS.members).map((m) => {
    if (!m || !HANDLE_RE.test(m.handle || "")) return null;
    const joined = Number(m.joined);
    return { handle: m.handle, name: cleanMemberName(m.name) || "?", role: ROLES.has(m.role) ? m.role : "member",
      joined: okTime(joined) ? joined : created, me: m.me === true };
  }).filter(Boolean);
  return { id: o.id, name, created, role: ROLES.has(o.role) ? o.role : "member", members,
    invite: typeof o.invite === "string" && INVITE_RE.test(o.invite) ? o.invite : "" };
}

// One entry of GET /v1/groups (the groups you are in) → { id, name, role, count }, or null.
export function cleanMine(o) {
  if (!o || !GID_RE.test(o.id || "")) return null;
  const name = cleanGroupName(o.name);
  if (!name) return null;
  const count = Math.floor(Number(o.count));
  return { id: o.id, name, role: ROLES.has(o.role) ? o.role : "member", count: count > 0 && count <= GLIMITS.members ? count : 1 };
}

// Fingerprint of a shared flow or figure (after cleanFlow): kind, folded name, steps or category, video. A group item
// stores it; publishing to the community is refused when it matches a group item shared by someone else, so a copy
// made from a group can't be taken public by mistake (it can't stop someone retyping it by hand).
export function fingerprint(f) {
  const name = String(f?.name || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return JSON.stringify([f?.kind === "fig" ? "fig" : "flow", name, f?.kind === "fig" ? f?.cat || "" : (f?.steps || []).join(","), f?.video || ""]);
}

// One entry of GET /v1/groups/:id/items → { ...cleanListed fields, mine }, or null.
export function cleanGroupItem(o) {
  const f = cleanListed(o);
  if (!f || f.gone) return null;
  return { ...f, mine: o.mine === true };
}

// Messages: on the group board (target "") or comments on an item shared in the group (target = its id).
// Members only, at most 500 characters, and deleted automatically 30 days after they were written.
export const MID_RE = /^m[0-9a-f]{15}$/;
export const MSG = { text: 500, page: 100, ttl: 30 * 864e5 };
export const cleanMsgText = (v) => cleanPara(v, MSG.text);
export const okTarget = (t) => t === "" || CID_RE.test(t || "");

// Older messages (roadmap §4): GET …/messages?before=<created>-<id>&limit=n returns the n messages just before that
// one (n 1–100, default 100), oldest first, and `more: true` when there are still older ones.
const BEFORE_RE = /^(\d{1,16})-(m[0-9a-f]{15})$/;
export const msgCursor = (m) => `${m.created}-${m.id}`;
// "<created>-<id>" → { created, id }, or null (also for "", meaning "the newest").
export function parseBefore(v) {
  const x = BEFORE_RE.exec(typeof v === "string" ? v : "");
  if (!x) return null;
  const created = Number(x[1]);
  return okTime(created) ? { created, id: x[2] } : null;
}
// ?limit= → 1…MSG.page; anything else gives MSG.page.
export const msgLimit = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= MSG.page ? n : MSG.page;
};
// Adds an older page to a list: no duplicates, oldest first, at most `cap` messages (the newest are kept).
export function mergeOlder(list, older, cap = 1000) {
  const seen = new Set(list.map((m) => m.id));
  return [...older.filter((m) => m && !seen.has(m.id)), ...list]
    .sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(-cap);
}

// One entry of GET /v1/groups/:id/messages → { id, target, text, name, mine, created }, or null.
export function cleanMessage(o) {
  if (!o || !MID_RE.test(o.id || "") || !okTarget(o.target ?? "")) return null;
  const text = cleanMsgText(o.text);
  const created = Number(o.created);
  if (!text || !okTime(created)) return null;
  return { id: o.id, target: o.target || "", text, name: cleanMemberName(o.name) || "?", mine: o.mine === true, created };
}

// Shared progress: a member may show the group their progress snapshot (the same format as friend links,
// src/social.js), but never their sync id or recent sessions. One snapshot per member, shown only in the groups where
// they turned it on. At most one upload every 10 s.
export const PROG = { body: 64 * 1024, minMs: 10000 };

// A snapshot as sent to the server → the object to store (sync id and sessions removed), or null if it is not one.
export function groupSnap(o) {
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  const { sy, rc, ...rest } = o;
  try {
    validateSnap(rest);
  } catch {
    return null;
  }
  return rest;
}

// One entry of GET /v1/groups/:id/progress → { handle, name, me, updated, snap (validateSnap) }, or null.
export function cleanCrew(o) {
  if (!o || !HANDLE_RE.test(o.handle || "")) return null;
  const updated = Number(o.updated);
  if (!okTime(updated)) return null;
  let snap;
  try {
    snap = validateSnap(o.snap);
  } catch {
    return null;
  }
  // Never trust a sync id or sessions that came through a group.
  return { handle: o.handle, name: cleanMemberName(o.name) || snap.name, me: o.me === true, updated, snap: { ...snap, sy: "", rc: [] } };
}

// Checking groups when the app opens (roadmap §1c). Your saved groups (id, secret, name, role, count, old) and the
// server's list of groups you are in (cleanMine) → { groups, gone }: saved groups updated with the server's name,
// role and member count, and the ones you are no longer in (removed by the organiser, or the group was closed).
// A group the server lists but this phone has no invite secret for is left out (it can't show its link).
export function mergeMine(saved, server) {
  const live = new Map((Array.isArray(server) ? server : []).filter((g) => g && GID_RE.test(g.id || "")).map((g) => [g.id, g]));
  const groups = [], gone = [];
  for (const g of Array.isArray(saved) ? saved : []) {
    if (!g || !GID_RE.test(g.id || "")) continue;
    const s = live.get(g.id);
    if (!s) { gone.push({ id: g.id, name: g.name }); continue; }
    groups.push({ ...g, name: s.name || g.name, role: s.role || g.role, count: s.count || g.count });
  }
  return { groups, gone };
}

// Messages written by others after the newest one you saw (seenAt, ms; 0 = never opened: all of them count).
export function unreadCount(list, seenAt) {
  const seen = Number(seenAt) || 0;
  return (Array.isArray(list) ? list : []).filter((m) => m && !m.mine && Number(m.created) > seen).length;
}

// Cards in the chat (roadmap §4): a flow or figure posted on a board is a message of exactly two lines, its name and
// a link to it, "<name>\n<app>#see=<ref>". <ref> is a built-in id (the same on every phone) or the server id of an
// item shared in the group or in the community. Older apps simply show the text; newer ones show a card that opens
// the item's sheet when this phone has it. The link is never rendered as a link: only <ref> is used, to look it up.
export const SEE_KEY = "see=";
export const BUILTIN_RE = /^[a-z0-9]+(?:-[a-z0-9]+){0,7}$/;
export const okRef = (r) => typeof r === "string" && r.length <= 60 && (BUILTIN_RE.test(r) || CID_RE.test(r));
export const seeLink = (base, ref) => `${base}#${SEE_KEY}${ref}`;
const CARD_LABEL = 60;
// → the message text, or "" when the ref is not one.
export function cardText(name, base, ref) {
  const label = cleanLine(name, CARD_LABEL) || "?";
  return okRef(ref) ? `${label}\n${seeLink(String(base).replace(/\s+/g, ""), ref)}` : "";
}
// A message's text (after cleanMsgText) → { label, ref } when it is a card, else null.
export function parseCard(text) {
  const m = /^([^\n]{1,60})\nhttps?:\/\/[^\s#]{1,200}#see=([a-z0-9-]{1,60})$/.exec(typeof text === "string" ? text : "");
  return m && okRef(m[2]) ? { label: m[1], ref: m[2] } : null;
}
// "…#see=<ref>" in an opened link → ref, or "".
export function parseSee(hash) {
  const m = /[#&?]see=([a-z0-9-]{1,60})$/.exec(String(hash || ""));
  return m && okRef(m[1]) ? m[1] : "";
}

// Chats panel (roadmap §5). One line of a message for the list of conversations: a card shows its name (card: true),
// anything else its text with line breaks folded into spaces, cut to `max` characters with "…".
export function chatPreview(text, max = 80) {
  const c = parseCard(text);
  const s = c ? c.label : String(typeof text === "string" ? text : "").replace(/\s+/g, " ").trim();
  const cut = Math.max(1, Math.min(200, Number(max) || 80));
  return { card: !!c, text: s.length > cut ? s.slice(0, cut - 1).trimEnd() + "…" : s };
}

// Your groups as conversations, newest message first; groups with no message (or not loaded yet) after them, by name.
// last: Map or object, group id → its newest message ({ created, … }).
export function chatOrder(groups, last) {
  const get = (id) => (last instanceof Map ? last.get(id) : last?.[id]);
  const at = (g) => Number(get(g.id)?.created) || 0;
  return (Array.isArray(groups) ? groups : []).filter((g) => g && GID_RE.test(g.id || ""))
    .sort((a, b) => at(b) - at(a) || String(a.name || "").localeCompare(String(b.name || "")));
}

// Chats panel, step (b): comment threads. GET /v1/groups/:id/threads lists the shared items of a group that have
// comments, newest first: { threads: [{ target, last, others, count }] } where `last` is the newest comment (as in
// messages), `others` the times of the newest comments written by others (at most THREADS.others, for unread counts
// against the time you last opened that thread) and `count` how many comments it has.
export const THREADS = { max: 50, others: 50 };
// One entry → { target, last, others, count }, or null.
export function cleanThread(o) {
  if (!o || typeof o !== "object" || !CID_RE.test(o.target || "")) return null;
  const last = cleanMessage(o.last);
  if (!last || last.target !== o.target) return null;
  const others = (Array.isArray(o.others) ? o.others : []).slice(0, THREADS.others).map(Number).filter(okTime);
  const count = Number.isInteger(o.count) && o.count > 0 ? Math.min(o.count, 1e6) : 1;
  return { target: o.target, last, others, count };
}
// The response → threads, newest first, without duplicates or junk, at most THREADS.max.
export function cleanThreads(r) {
  const seen = new Set(), out = [];
  for (const x of Array.isArray(r?.threads) ? r.threads : []) {
    const th = cleanThread(x);
    if (th && !seen.has(th.target)) { seen.add(th.target); out.push(th); }
  }
  return out.sort((a, b) => b.last.created - a.last.created).slice(0, THREADS.max);
}
// Comments by others after the time you last saw that thread (0 = never: all of them count).
export const threadUnread = (th, seenAt) => (th?.others || []).filter((x) => x > (Number(seenAt) || 0)).length;

// The whole list of conversations: each group's board and each item thread, newest first; boards with no message
// (or not loaded yet) after them, by group name. last: group id → newest board message; threads: group id → threads.
// → [{ kind: "board", group } | { kind: "item", group, thread }]
export function chatEntries(groups, last, threads) {
  const get = (m, id) => (m instanceof Map ? m.get(id) : m?.[id]);
  const gs = chatOrder(groups, last);
  const rows = gs.map((g) => ({ kind: "board", group: g, at: Number(get(last, g.id)?.created) || 0 }));
  for (const g of gs) {
    for (const th of get(threads, g.id) || []) rows.push({ kind: "item", group: g, thread: th, at: th.last.created });
  }
  return rows.sort((a, b) => b.at - a.at || (a.kind === b.kind ? 0 : a.kind === "board" ? -1 : 1)
    || String(a.group.name || "").localeCompare(String(b.group.name || ""))).map(({ at, ...r }) => r);
}

// Chats panel, step (c): what an item sheet's Comments button says. list: a group's threads (cleanThreads), or
// undefined when they were not loaded yet. → { known, count, unread } for the thread on `target`.
export function threadSummary(list, target, seenAt) {
  if (!Array.isArray(list)) return { known: false, count: 0, unread: 0 };
  const th = list.find((x) => x && x.target === target);
  return { known: true, count: th ? Math.max(0, Number(th.count) || 0) : 0, unread: th ? threadUnread(th, seenAt) : 0 };
}
