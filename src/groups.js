// Groups (practice crews) client, served by the sync Worker (server/groups.js). Members only: every call is signed
// with your sync key. Joining sends only the group id, its invite secret and the name you choose for the group.
// Everything received goes through src/groupcheck.js and is escaped when rendered.
import { call } from "./sync.js";
import { GID_RE, SECRET_RE, cleanGroup, cleanMine, cleanGroupName, cleanMemberName } from "./groupcheck.js";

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
