// Groups (practice crews) client, served by the sync Worker (server/groups.js). Members only: every call is signed
// with your sync key. Joining sends only the group id, its invite secret and the name you choose for the group.
// Everything received goes through src/groupcheck.js and is escaped when rendered.
import { call } from "./sync.js";
import { GID_RE, SECRET_RE, HANDLE_RE, GLIMITS, MID_RE, MSG, cleanGroup, cleanMine, cleanGroupName, cleanMemberName, cleanGroupItem, cleanMessage, cleanMsgText, okTarget, msgCursor, parseBefore, cleanCrew, groupSnap, cleanThreads } from "./groupcheck.js";
import { cleanFlow, CID_RE } from "./flowcheck.js";

const auth = (key, body) => ({
  headers: { Authorization: `Bearer ${key}`, ...(body !== undefined && { "Content-Type": "application/json" }) },
  ...(body !== undefined && { body: JSON.stringify(body) })
});

// → { id, secret, created }
export async function createGroup(name, member, key) {
  const r = await call("/v1/groups", { method: "POST", ...auth(key, { name: cleanGroupName(name), member: cleanMemberName(member) }) });
  if (!GID_RE.test(r.id || "") || !SECRET_RE.test(r.secret || "")) throw new Error("bad_reply");
  return { id: r.id, secret: r.secret };
}

// → the group (cleanGroup) once joined
export async function joinGroup(id, secret, name, key) {
  if (!GID_RE.test(id) || !SECRET_RE.test(secret)) throw new Error("bad_invite");
  const r = await call(`/v1/groups/${id}/members`, { method: "POST", ...auth(key, { secret, name: cleanMemberName(name) }) });
  const g = cleanGroup(r.group);
  if (!g) throw new Error("bad_reply");
  return g;
}

export async function getGroup(id, key) {
  if (!GID_RE.test(id)) throw new Error("bad_id");
  const g = cleanGroup(await call(`/v1/groups/${id}`, auth(key)));
  if (!g) throw new Error("bad_reply");
  return g;
}

export async function myGroups(key) {
  const r = await call("/v1/groups", auth(key));
  return (Array.isArray(r.groups) ? r.groups : []).map(cleanMine).filter(Boolean);
}

// → { closed } (true when you were the owner: the group is deleted for everyone)
export async function leaveGroup(id, key) {
  if (!GID_RE.test(id)) throw new Error("bad_id");
  const r = await call(`/v1/groups/${id}/members/me`, { method: "DELETE", ...auth(key) });
  return { closed: r.closed === true };
}

// The organiser removes a member (their handle in this group). → { ok }
export async function removeMember(id, handle, key) {
  if (!GID_RE.test(id) || !HANDLE_RE.test(handle)) throw new Error("bad_id");
  await call(`/v1/groups/${id}/members/${handle}`, { method: "DELETE", ...auth(key) });
  return { ok: true };
}

// The organiser makes a new invite secret (old links stop working). → the new secret
export async function newInvite(id, key) {
  if (!GID_RE.test(id)) throw new Error("bad_id");
  const r = await call(`/v1/groups/${id}/secret`, { method: "POST", ...auth(key) });
  if (!SECRET_RE.test(r.secret || "")) throw new Error("bad_reply");
  return r.secret;
}

// Whether a saved invite secret is still the group's current one (invite = start of its sha256, from getGroup).
// Unknown (old Worker, no invite): true.
export async function inviteCurrent(secret, invite) {
  if (!invite) return true;
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").startsWith(invite);
}

// Flows and figures shared only in a group (members only). → [cleanGroupItem]
export async function groupItems(id, key) {
  if (!GID_RE.test(id)) throw new Error("bad_id");
  const r = await call(`/v1/groups/${id}/items`, auth(key));
  return (Array.isArray(r.items) ? r.items : []).slice(0, GLIMITS.items).map(cleanGroupItem).filter(Boolean);
}

// Share (iid empty) or update (iid = your shared copy). flow: fields as in cleanFlow. → { id, updated }
export function shareInGroup(id, flow, key, iid = "") {
  if (!GID_RE.test(id)) throw new Error("bad_id");
  const body = cleanFlow(flow);
  return iid && CID_RE.test(iid)
    ? call(`/v1/groups/${id}/items/${iid}`, { method: "PUT", ...auth(key, body) })
    : call(`/v1/groups/${id}/items`, { method: "POST", ...auth(key, body) });
}

export function unshareInGroup(id, iid, key) {
  if (!GID_RE.test(id) || !CID_RE.test(iid)) throw new Error("bad_id");
  return call(`/v1/groups/${id}/items/${iid}`, { method: "DELETE", ...auth(key) });
}

// Messages: the group board (target "") or comments on an item shared in the group (target = its id).
// Deleted on the server 30 days after they were written. → [cleanMessage], oldest first
export async function listMessages(id, target, key) {
  return (await messagesPage(id, target, key)).list;
}

// One page: the newest messages, or with `before` (a message) the ones just before it. → { list, more }, oldest
// first; `more` is true only when the server says older ones remain (an older Worker never does).
export async function messagesPage(id, target, key, before = null) {
  if (!GID_RE.test(id) || !okTarget(target)) throw new Error("bad_id");
  const q = new URLSearchParams();
  if (target) q.set("target", target);
  if (before) {
    const cur = msgCursor(before);
    if (!parseBefore(cur)) throw new Error("bad_id");
    q.set("before", cur);
  }
  const qs = q.toString();
  const r = await call(`/v1/groups/${id}/messages${qs ? "?" + qs : ""}`, auth(key));
  let list = (Array.isArray(r.messages) ? r.messages : []).slice(-MSG.page).map(cleanMessage).filter(Boolean);
  // An older Worker ignores `before` and sends the newest again: keep only what is really older.
  if (before) list = list.filter((m) => m.created < before.created || (m.created === before.created && m.id < before.id));
  return { list, more: r.more === true && list.length > 0 };
}

// Chats panel (roadmap §5b): the shared items of a group that have comments, newest first. → [cleanThread]
// An older Worker without the route answers 404: the caller treats any error as "no threads".
export async function listThreads(id, key) {
  if (!GID_RE.test(id)) throw new Error("bad_id");
  return cleanThreads(await call(`/v1/groups/${id}/threads`, auth(key)));
}

export function postMessage(id, target, text, key) {
  if (!GID_RE.test(id) || !okTarget(target)) throw new Error("bad_id");
  return call(`/v1/groups/${id}/messages`, { method: "POST", ...auth(key, { target, text: cleanMsgText(text) }) });
}

export function deleteMessage(id, mid, key) {
  if (!GID_RE.test(id) || !MID_RE.test(mid)) throw new Error("bad_id");
  return call(`/v1/groups/${id}/messages/${mid}`, { method: "DELETE", ...auth(key) });
}

// Shared progress (roadmap §1): show your progress snapshot to a group, or stop. The snapshot is the friend-link one
// without your sync id and sessions (removed here and again by the server).
export function showProgress(id, snap, key) {
  if (!GID_RE.test(id)) throw new Error("bad_id");
  const body = groupSnap(snap);
  if (!body) throw new Error("bad_snap");
  return call(`/v1/groups/${id}/progress`, { method: "PUT", ...auth(key, body) });
}

export function hideProgress(id, key) {
  if (!GID_RE.test(id)) throw new Error("bad_id");
  return call(`/v1/groups/${id}/progress`, { method: "DELETE", ...auth(key) });
}

// Updates your snapshot in every group where you show it (one request for all of them).
export function pushProgress(snap, key) {
  const body = groupSnap(snap);
  if (!body) throw new Error("bad_snap");
  return call("/v1/groups/progress", { method: "PUT", ...auth(key, body) });
}

// → [cleanCrew]: the members of a group who show their progress there.
export async function crewProgress(id, key) {
  if (!GID_RE.test(id)) throw new Error("bad_id");
  const r = await call(`/v1/groups/${id}/progress`, auth(key));
  return (Array.isArray(r.progress) ? r.progress : []).slice(0, GLIMITS.members).map(cleanCrew).filter(Boolean);
}
