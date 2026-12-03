// Groups (practice crews): the validator shared by the app (src/groups.js) and the sync Worker (server/groups.js).
// A group has a server-made id and a random invite secret; the invite link is <app>#join=<id>.<secret>.
// Everything here comes from other people: keep only well-formed, bounded values. Pure: no DOM, no storage, no network.
import { cleanLine, cleanListed } from "./flowcheck.js";

export const GID_RE = /^g[0-9a-f]{15}$/;           // group id (made by the server)
export const SECRET_RE = /^[A-Za-z0-9_-]{32}$/;   // invite secret (24 random bytes, base64url)
export const HANDLE_RE = /^[0-9a-f]{16}$/;        // a member as others see them (not their sync id)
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

// A group as GET /v1/groups/:id returns it → { id, name, created, role, members: [{ handle, name, role, joined, me }] }, or null.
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
  return { id: o.id, name, created, role: ROLES.has(o.role) ? o.role : "member", members };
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
