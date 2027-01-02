import { LANGS, makeT, detectLang } from "./i18n.js";
import { SEED, CATS, FLOW_TYPES, ROLES, STATUS, LEVELS, GUIDE_BASE, ACROPEDIA_BASE, ACROPEDIA_ALL } from "./catalog.js";
import { PHOTOS } from "./photos.js";
import { videoInfo, platformName, shrinkImage } from "./media.js";
import { all, put, remove, clearAll, exportAll, importAll, getSetting, setSetting } from "./store.js";
import { today, weekly, streakWeeks, totals, practice, statusOf, statusCounts, suggestions, findUrl, igInfo, tagUrl, cleanHiddenLevels, toggleLevel, splitByLevel, levelGroups, LIB_KINDS, cleanLibFilter, libFilterForTab, libKindMatch, newFor, nextFigures, figureTree, stepChoices, stepGaps } from "./stats.js";
import { SNAP_KEY, encodeSnap, decodeSnap, snapFromText, buildSnap, validateSnap, together, compare, sameName, crewOn } from "./social.js";
import { syncConfigured, syncUrl, pushSnap, pullSnaps, deleteSnap, newKey, sidFor } from "./sync.js";
import { toItem, itemId, fetchCommunity, publishFlow, unpublishFlow, reportFlow } from "./community.js";
import { createGroup, joinGroup, getGroup, myGroups, leaveGroup, removeMember, newInvite, inviteCurrent, groupItems, shareInGroup, unshareInGroup, listMessages, listThreads, messagesPage, postMessage, deleteMessage, showProgress, hideProgress, pushProgress, crewProgress } from "./groups.js";
import { GID_RE, SECRET_RE, GLIMITS, MSG, parseInvite, inviteLink, cleanGroupName, cleanMemberName, cleanMsgText, mergeMine, unreadCount, mergeOlder, cardText, parseCard, parseSee, chatPreview, chatOrder, chatEntries, threadUnread, threadSummary, THREADS } from "./groupcheck.js";
import { cleanFlow, cleanVideo, CID_RE } from "./flowcheck.js";
import { FIG_IDS } from "./catalog.js";
import { dayText, stampText, numText } from "./dates.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const TABS = ["library", "log", "progress", "friends", "chats", "data"];
const LIB_PAGE = 40;
const SEED_BY_ID = new Map(SEED.map((i) => [i.id, i]));

const PLAY = `<svg class="ig-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="4"/><path d="M10 9l5 3-5 3z" fill="currentColor"/></svg>`;
const IG = `<svg class="ig-ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1"/></svg>`;

// List or grid per tab; the Library (roadmap §7) starts from what the old Figures tab used.
function libView(v) {
  const ok = (x) => (x === "grid" ? "grid" : "list");
  return { library: ok(v?.library ?? v?.figures) };
}

const S = {
  lang: LANGS[getSetting("lang", "")] ? getSetting("lang", "") : detectLang(),
  roles: getSetting("roles", ["base", "flyer"]),
  items: new Map(),
  progress: new Map(),
  sessions: [],
  refs: [],
  photos: [], // your own photos: { id, target, blob, url (object URL), added }
  practice: new Map(),
  hidden: 0,
  videos: [], // your own video clips: { id, target, blob, name, type, size, added, url (object URL) }
  libf: { q: "", kind: "all", cat: "all", status: "all" }, // Library filters (roadmap §7): search, type, figure category, status
  logQ: "",
  friendQ: "",
  draft: { items: [], mood: 0, editing: null },
  sheet: null,
  install: null,
  friends: [], // snapshots friends shared with you: { id, name, at, p, x, rc, stats, alias, received }
  me: getSetting("me", null), // { id, name, note, key } (key: write key for the sync server, made when sync is turned on)
  sync: getSetting("sync", false),
  thumbs: getSetting("thumbs", false), // show YouTube video thumbnails (loaded from i.ytimg.com)
  AP: null, // Acropedia library, loaded on first use
  lib: { q: "", tag: "", n: LIB_PAGE },
  view: libView(getSetting("view", {})), // list or grid, per tab
  hideLv: cleanHiddenLevels(getSetting("hideLv", null)), // levels hidden per tab (roadmap §6; "library" since §7)
  foldLv: cleanHiddenLevels(getSetting("foldLv", null)), // level headings folded per tab (roadmap §6b), same shape
  groups: cleanGroups(getSetting("groups", [])), // [{ id, secret, name, role, count }]: groups you are in (src/groups.js)
  groupView: new Map(), // id → the group as last fetched (members), only while the app is open
  msgs: new Map(), // "<group>|<target>" → { list, loading, err }: board ("" target) and comments, only while open
  msgDraft: {}, // "<group>|<target>" → text being written (kept across re-renders)
  gshares: getSetting("gshares", {}), // item id → { group id: { cid, at } }: where your flows and figures are shared in groups
  gprog: getSetting("gprog", {}), // group id → true: groups where you show your progress (server/groups.js, migration 0005)
  crew: new Map(), // group id → [cleanCrew]: members who show their progress there, only while the app is open
  unread: new Map(), // group id → board messages from others since you last opened it (checkGroups), only while open
  lastMsg: new Map(), // group id → newest board message (Chats tab, roadmap §5), only while open
  threads: new Map() // group id → [cleanThread]: shared items with comments (Chats tab, §5b), only while open
};
let t = makeT(S.lang);

// ---------- helpers ----------
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
// Text that may be translated ({ en, es, eu }) or plain.
const txt = (v) => (!v ? "" : typeof v === "string" ? v : v[S.lang] || v.en || "");
const nm = (it) => (!it ? "?" : typeof it.name === "string" ? it.name : it.name[S.lang] || it.name.en);
const figs = () => [...S.items.values()].filter((i) => i.kind === "fig" && tracked(i));
// Items from other people: community ones, and ones shared in a group (it.group = group id). Not editable.
const external = (it) => !!(it?.community || it?.group);
// Community and group flows count as yours (lists, log, progress, stats) once you track them: a status, a goal or a session.
const tracked = (it) => !external(it) || S.progress.has(it.id) || S.practice.has(it.id);
const flows = () => [...S.items.values()].filter((i) => i.kind === "flow" && tracked(i));
// Downloaded community items (flows and figures; kind narrows it).
const communityItems = (kind) => [...S.items.values()].filter((i) => i.community && (!kind || i.kind === kind));
const prog = (id) => ({ id, base: 0, flyer: 0, notes: "", fav: false, ...S.progress.get(id) });
const st = (id) => statusOf(S.progress.get(id), S.roles);
const sortItems = (list) => list.sort((a, b) => a.level - b.level || nm(a).localeCompare(nm(b), S.lang));
const stepsOf = (fl) => (fl.steps || []).filter((id) => S.items.has(id));
const tagOf = (it) => (it.tag || nm(it)).replace(/[^\p{L}\p{N}_]/gu, "").toLowerCase();
const statusName = (v) => t.list("status")[v] ?? "";
const pill = (v) => `<span class="st s${v}">${esc(statusName(v))}</span>`;
// Level meter: filled dots for the level, hollow ones for the rest (shape, not only colour, tells them apart).
const dots = (l) => `<span class="lvl" role="img" aria-label="${esc(t.list("levels")[l])}">${"●".repeat(l)}<i>${"○".repeat(4 - l)}</i></span>`;
// Photos: your own first, then the bundled reference photos (Wikimedia Commons, credited).
const myPhotos = (id) => S.photos.filter((p) => p.target === id);
const refPhotos = (id) => PHOTOS[id] || [];
// Video thumbnails come from YouTube (i.ytimg.com) and only when the user turned them on in Settings.
const ytThumb = (url) => {
  const v = S.thumbs ? videoInfo(url) : null;
  return v?.kind === "youtube" ? `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg` : "";
};
const thumbOf = (id) => myPhotos(id)[0]?.url || refPhotos(id)[0]?.src || ytThumb(S.items.get(id)?.video) || "";
// Name of an entry that may only exist in a friend's app (their own figure, or a library pick).
const idName = (id, fr) => (S.items.has(id) ? nm(S.items.get(id)) : fr?.x?.[id] || S.AP?.find((a) => "ap-" + a[0] === id)?.[1] || id.replace(/^(u|ap)-/, ""));
const friendOf = (partner) => S.friends.find((f) => sameName(f.alias || f.name, partner));
const daysAgo = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso)) / 864e5));
const markChanged = () => {
  setSetting("changed", new Date().toISOString());
  schedulePush();
  scheduleGroupPush();
};
// Search: case- and accent-insensitive ("lavadora" finds "Lavadora", "plancha" finds "Plancha", "egoera" finds "Egoera").
const fold = (v) => String(v ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const hits = (q, ...fields) => !q || fields.some((f) => fold(f).includes(q));
const flowHit = (it, q) => hits(q, nm(it), it.tag, txt(it.desc), it.by, t("ft_" + it.type), ...stepsOf(it).map((id) => nm(S.items.get(id))));
const myVideo = (id) => S.videos.find((v) => v.target === id);
const link = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`;
const opt = (v, label, sel) => `<option value="${esc(v)}" ${String(v) === String(sel) ? "selected" : ""}>${esc(label)}</option>`;
// Each language named in itself, marked with its own lang so screen readers pronounce it right (WCAG 3.1.2).
const langOpts = (sel) => Object.entries(LANGS).map(([k, v]) => `<option value="${k}" lang="${k}" ${k === sel ? "selected" : ""}>${esc(v)}</option>`).join("");

function fmtDate(s, long = false) {
  if (!s) return "";
  const [y, m, d] = s.split("-").map(Number);
  return dayText(new Date(y, m - 1, d), S.lang, { year: long || y !== new Date().getFullYear() });
}

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.h);
  toast.h = setTimeout(() => { el.hidden = true; }, 2600);
}

// ---------- data ----------
async function load() {
  const [items, progress, sessions, refs, photos, friends, videos] = await Promise.all(["items", "progress", "sessions", "refs", "photos", "friends", "videos"].map(all));
  S.videos.forEach((v) => URL.revokeObjectURL(v.url));
  S.videos = videos.filter((v) => v.blob).map((v) => ({ ...v, url: URL.createObjectURL(v.blob) }));
  S.friends = friends.sort((a, b) => (b.at || "").localeCompare(a.at || ""));
  S.photos.forEach((p) => URL.revokeObjectURL(p.url));
  S.photos = photos.filter((p) => p.blob).map((p) => ({ ...p, url: URL.createObjectURL(p.blob) }))
    .sort((a, b) => (b.added || "").localeCompare(a.added || ""));
  S.items = new Map(SEED.map((i) => [i.id, i]));
  items.forEach((i) => S.items.set(i.id, i));
  for (const [id, i] of S.items) if (i.hidden) S.items.delete(id);
  S.hidden = items.filter((i) => i.hidden).length;
  S.progress = new Map(progress.map((p) => [p.id, p]));
  S.sessions = sessions;
  S.refs = refs;
  for (const i of items) if (i?.gshare && !S.gshares[i.id]) S.gshares[i.id] = i.gshare; // first version (2026-12-03)
  await loadCommunity();
  sortData();
}

// Downloaded community flows join the items, except your own published ones (you have the original) and
// flows you reported.
async function loadCommunity() {
  for (const [id, i] of S.items) if (external(i)) S.items.delete(id);
  const mine = new Set([...S.items.values()].map((i) => i.pub).filter(Boolean));
  const reported = new Set(getSetting("reported", []));
  const inGroup = new Set(S.groups.map((g) => g.id));
  for (const c of await all("community")) {
    if (!c?.cid || S.items.has(c.id)) continue;
    // Items shared in your groups (stored next to community ones, id "gi-…"), only while you are in that group.
    if (c.group) { if (inGroup.has(c.group)) S.items.set(c.id, c); continue; }
    if (c.community && !mine.has(c.cid) && !reported.has(c.cid)) S.items.set(c.id, c);
  }
}

function sortData() {
  S.sessions.sort((a, b) => b.date.localeCompare(a.date) || (b.created || "").localeCompare(a.created || ""));
  S.refs.sort((a, b) => (b.added || "").localeCompare(a.added || ""));
  S.practice = practice(S.sessions);
}

async function saveProgress(p) {
  p.updated = new Date().toISOString();
  S.progress.set(p.id, p);
  markChanged();
  await put("progress", p);
}

// Instagram links are stored in canonical form, without the share-tracking parameters (?igsh=...).
const cleanUrl = (url) => igInfo(url)?.url || url;

async function addRef(rawUrl, target, note = "") {
  const url = cleanUrl(rawUrl);
  const dup = S.refs.find((r) => r.url === url);
  if (dup) {
    if (target && !S.items.has(dup.target)) {
      dup.target = target;
      await put("refs", dup);
    }
    return null;
  }
  const r = { id: uid(), url, target: target || null, note: note.slice(0, 140), added: new Date().toISOString() };
  S.refs.unshift(r);
  await put("refs", r);
  return r;
}

// ---------- static text ----------
function applyStatic() {
  document.documentElement.lang = S.lang;
  $$("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  $$("[data-i18n-ph]").forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  $$("[data-i18n-aria]").forEach((el) => { el.setAttribute("aria-label", t(el.dataset.i18nAria)); });
  $$("[data-i18n-title]").forEach((el) => { el.title = t(el.dataset.i18nTitle); });
  $$("[data-i18n-list]").forEach((el) => { el.innerHTML = t.list(el.dataset.i18nList).map((x) => `<li>${esc(x)}</li>`).join(""); });
  $("#lang").innerHTML = langOpts(S.lang);
  const rv = S.roles.length === 2 ? "both" : S.roles[0];
  $$("[name=roles]").forEach((r) => { r.checked = r.value === rv; });
  $("#install").hidden = !S.install;
  $("#thumbs").checked = S.thumbs;
}

function renderAll() {
  applyStatic();
  refresh();
  renderSheet();
}

function refresh() {
  renderLibrary();
  renderLog();
  renderProgress();
  renderFriends();
  renderChats();
  renderData();
}

function goto(tab) {
  // Old links and bookmarks (#figures, #flows) open the Library with the matching type filter.
  if (tab === "figures" || tab === "flows") {
    S.libf = { ...S.libf, ...libFilterForTab(tab) };
    renderLibrary();
    tab = "library";
  }
  if (!TABS.includes(tab)) tab = "library";
  $$(".tab").forEach((s) => { s.hidden = s.dataset.tab !== tab; });
  $$("#tabs button, .top .gear").forEach((b) => b.setAttribute("aria-current", b.dataset.goto === tab ? "page" : "false"));
  if (location.hash !== "#" + tab) history.replaceState(null, "", "#" + tab);
  window.scrollTo(0, 0);
  $("#fab").hidden = !["library", "progress"].includes(tab);
  if (tab === "friends") pullFriends();
  if (tab === "chats") loadChats();
}

// ---------- lists ----------
const chip = (group, v, label, on, pre = "") =>
  `<button type="button" class="chip" data-act="filter" data-group="${group}" data-v="${esc(v)}" aria-pressed="${on}">${pre}${esc(label)}</button>`;

function itemCard(it) {
  const p = S.progress.get(it.id);
  const pr = S.practice.get(it.id);
  const nrefs = S.refs.filter((r) => r.target === it.id).length;
  const sub = [it.kind === "fig" ? t("cat_" + it.cat) : t("ft_" + it.type)];
  if (it.community) sub.push(t("comm_by", { x: it.by || "?" }));
  if (it.group) sub.push(t("gitem_by_short", { g: groupName(it.group), x: it.by || "?" }));
  if (Object.keys(gshareOf(it.id)).length) sub.push(t("gshare_short"));
  if (it.pub) sub.push(t("comm_shared"));
  if (nrefs) sub.push(t("n_refs", { n: nrefs }));
  if (pr) sub.push(t("n_practiced", { n: pr.count }));
  if (it.video || myVideo(it.id)) sub.push("▶ " + t("video"));
  const steps = it.kind === "flow" ? stepsOf(it) : [];
  const thumb = thumbOf(it.id);
  return `<button type="button" class="item s${st(it.id)}${thumb ? " has-thumb" : ""}" data-act="open" data-id="${esc(it.id)}">
    ${thumb ? `<img class="thumb" src="${esc(thumb)}" alt="" loading="lazy">` : ""}
    <span class="item-top"><b>${kindMark(it)}${p?.fav ? '<span class="fav">★</span> ' : ""}${esc(nm(it))}</b>${dots(it.level)}</span>
    <span class="item-sub">${esc(sub.join(" · "))}</span>
    ${steps.length ? `<span class="steps">${steps.map((id) => esc(nm(S.items.get(id)))).join(" → ")}</span>` : ""}
    <span class="pills">${S.roles.map((r) => `<span class="role">${esc(t("role_" + r))}</span>${pill(p?.[r] ?? 0)}`).join("")}</span>
  </button>`;
}

// Items under level headings. With a tab ("library"), each heading is a button that folds or unfolds its
// level (roadmap §6b); a folded level keeps its heading and count but not its cards.
function byLevel(list, view = "list", tab = "") {
  return levelGroups(list, tab ? S.foldLv[tab] : []).map(({ level: l, items: xs, folded }) => {
    const name = esc(t.list("levels")[l]);
    const body = folded ? "" : view === "grid" ? `<div class="grid">${xs.map(gridCard).join("")}</div>` : `<div class="items">${xs.map(itemCard).join("")}</div>`;
    if (!tab) return `<h2 class="lvl-h">${name} <span class="hint">${xs.length}</span></h2>${body}`;
    return `<h2 class="lvl-h"><button type="button" class="lvl-fold" data-act="lv-fold" data-tab="${tab}" data-v="${l}" aria-expanded="${!folded}" title="${esc(t(folded ? "lv_unfold" : "lv_fold"))}"><span class="caret" aria-hidden="true">▾</span>${name} <span class="hint">${xs.length}${folded ? " · " + esc(t("lv_folded")) : ""}</span></button></h2>${body}`;
  }).join("");
}

// Grid card: your photo, a reference photo or (if thumbnails are on) the YouTube frame; otherwise a generated icon:
// the item's initials on a colour of its category, over a faint figure/flow glyph.
const CAT_HUE = { lbase: 18, standing: 205, therapeutic: 150, trio: 275, transition: 38, flow: 225, washing: 190, pop: 335 };
const GLYPH = {
  fig: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="4.5" r="2"/><path d="M12 7v7M7 10l5-1 5 1M9 21l3-7 3 7"/></svg>`,
  flow: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M7 6h10M18 8l-5 8M6 8l5 8"/></svg>`
};
// Small figure or flow glyph before a card's name, so the two stay told apart in the Library (roadmap §7).
const kindMark = (it) => `<span class="kind-ico" title="${esc(t(it.kind === "flow" ? "kind_flow" : "kind_fig"))}">${GLYPH[it.kind] || ""}</span><span class="sr-only">${esc(t(it.kind === "flow" ? "kind_flow" : "kind_fig"))}: </span>`;
const initials = (name) => (String(name).match(/[\p{L}\p{N}]+/gu) || ["?"]).slice(0, 2).map((w) => w[0].toLocaleUpperCase()).join("");
const hueOf = (it) => {
  let h = 0;
  for (const c of it.id) h = (h * 31 + c.charCodeAt(0)) % 997;
  return ((CAT_HUE[it.kind === "fig" ? it.cat : it.type] ?? 210) + (h % 24) - 12 + 360) % 360;
};

function gridCard(it) {
  const p = S.progress.get(it.id);
  const thumb = thumbOf(it.id);
  // A YouTube frame (no photo of yours or reference photo) becomes a short flipbook of the video: see previewTick.
  const yt = thumb && thumb === ytThumb(it.video) ? videoInfo(it.video).id : "";
  const pic = thumb ? `<img class="pic" src="${esc(thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer"${yt ? ` data-yt="${esc(yt)}"` : ""}>`
    : `<span class="gen" style="--h:${hueOf(it)}" aria-hidden="true">${GLYPH[it.kind] || ""}<span>${esc(initials(nm(it)))}</span></span>`;
  // Visible: role initial + colour dot; screen readers get "Base: Solid" instead (title alone is rarely read).
  const roles = S.roles.map((r) => `<span title="${esc(t("role_" + r))}"><span aria-hidden="true">${esc(t("role_" + r)[0])} <span class="dot s${p?.[r] ?? 0}"></span></span><span class="sr">${esc(t("role_" + r) + ": " + statusName(p?.[r] ?? 0))}</span></span>`).join("");
  return `<button type="button" class="card-g s${st(it.id)}" data-act="open" data-id="${esc(it.id)}">
    ${pic}${p?.fav ? `<span class="fav" aria-label="${esc(t("fav"))}">★</span>` : ""}${it.community ? `<span class="badge">${esc(t("community"))}</span>` : it.group ? `<span class="badge">${esc(groupName(it.group))}</span>` : ""}
    <span class="meta"><b>${kindMark(it)}${esc(nm(it))}</b>${pill(st(it.id))}<span class="rl">${dots(it.level)}${roles}</span></span>
  </button>`;
}

// Grid previews of flows with a YouTube video: cards on screen step through the frames YouTube itself publishes for
// every video (mq1-mq3, taken at about 1/4, 1/2 and 3/4 of it) next to the usual preview image, so a flow shows
// a few moments of its movement. Only with video thumbnails on (Settings), only cards on screen, never in a hidden
// tab or behind a sheet, and not at all with "reduce motion". Frames load from i.ytimg.com like the thumbnail;
// a missing frame is skipped. Nothing is copied or stored.
const FRAMES = ["mqdefault", "mq1", "mq2", "mq3"];
const badFrames = new Map(); // video id -> frames YouTube doesn't have
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
function previewTick() {
  if (!S.thumbs || reduceMotion.matches || document.hidden || S.sheet) return;
  const h = innerHeight;
  for (const img of $$(".tab:not([hidden]) img.pic[data-yt]")) {
    const r = img.getBoundingClientRect();
    if (!r.width || r.bottom < 0 || r.top > h || !img.complete) continue;
    const id = img.dataset.yt, bad = badFrames.get(id) || new Set();
    const frames = FRAMES.filter((f) => !bad.has(f));
    if (frames.length < 2) continue;
    const next = frames[(frames.indexOf(img.dataset.f || "mqdefault") + 1) % frames.length];
    const pre = new Image();
    pre.referrerPolicy = "no-referrer";
    pre.onload = () => {
      // YouTube answers a missing frame with a 120x90 grey placeholder.
      if (pre.naturalWidth <= 120) return badFrames.set(id, bad.add(next));
      if (img.dataset.yt !== id) return;
      img.src = pre.src;
      img.dataset.f = next;
    };
    pre.onerror = () => badFrames.set(id, bad.add(next));
    pre.src = `https://i.ytimg.com/vi/${id}/${next}.jpg`;
  }
}
setInterval(previewTick, 1100);

const LIST_ICO =`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>`;
const GRID_ICO = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`;
function renderViewToggles() {
  $$(".viewtog").forEach((el) => {
    const tab = el.dataset.view, v = S.view[tab];
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", t("view_label"));
    el.innerHTML = `<button type="button" data-act="view" data-tab="${tab}" data-v="list" aria-pressed="${v !== "grid"}" aria-label="${esc(t("view_list"))}" title="${esc(t("view_list"))}">${LIST_ICO}</button>
      <button type="button" data-act="view" data-tab="${tab}" data-v="grid" aria-pressed="${v === "grid"}" aria-label="${esc(t("view_grid"))}" title="${esc(t("view_grid"))}">${GRID_ICO}</button>`;
  });
}

// Level chips (roadmap §6): pressed = shown, with a tick; tapping one hides or shows that level on this tab.
function renderLevelChips(tab) {
  const el = $("#lb-levels");
  el.setAttribute("role", "group");
  el.setAttribute("aria-label", t("lv_label"));
  el.innerHTML = LEVELS.map((l) => {
    const on = !S.hideLv[tab].includes(l);
    return `<button type="button" class="chip lv-chip" data-act="lv" data-tab="${tab}" data-v="${l}" aria-pressed="${on}"><span class="tick" aria-hidden="true">${on ? "✓" : ""}</span>${esc(t.list("levels")[l])}</button>`;
  }).join("");
}
// The list after the level filter, or why it is empty (everything that matches sits in a hidden level).
function levelList(tab, list) {
  const { shown, hiddenN } = splitByLevel(list, S.hideLv[tab]);
  const count = t("n_shown", { n: shown.length }) + (hiddenN ? " · " + t("lv_hidden", { n: hiddenN }) : "");
  const html = shown.length ? byLevel(shown, S.view[tab], tab)
    : `<div class="empty"><p>${esc(t("lv_empty", { n: hiddenN }))}</p><button type="button" class="btn" data-act="lv-all" data-tab="${tab}">${esc(t("lv_all"))}</button></div>`;
  return { html, count };
}

const noMatch = (act) => `<div class="empty"><p>${esc(t("none_match"))}</p><button type="button" class="btn" data-act="${act}">${esc(t("filters_clear"))}</button></div>`;

// One Library for figures and flows (roadmap §7): one search, a type filter row, the category row when only figures
// are shown, and the status and level filters. Stored data is unchanged (figures and flows stay apart); only the lists merge.
const libHit = (it, q) => (it.kind === "flow" ? flowHit(it, q) : hits(q, nm(it), it.tag, txt(it.desc), it.by));
const statusHit = (it) => S.libf.status === "all" || st(it.id) === Number(S.libf.status);
const kindLabel = (k) => (k === "all" ? t("all") : k === "fig" ? t("tab_figures") : k === "community" ? t("community") : t("ft_" + k));

function renderLibrary() {
  const f = S.libf;
  $("#lb-kinds").innerHTML = LIB_KINDS.map((k) => chip("kind", k, kindLabel(k), f.kind === k)).join("");
  const cats = $("#lb-cats");
  cats.hidden = f.kind !== "fig";
  cats.innerHTML = f.kind === "fig" ? ["all", ...CATS].map((c) => chip("cat", c, c === "all" ? t("all") : t("cat_" + c), f.cat === c)).join("") : "";
  $("#lb-status").innerHTML = ["all", ...STATUS].map((v) => chip("status", v, v === "all" ? t("any_status") : statusName(v),
    String(f.status) === String(v), v === "all" ? "" : `<span class="dot s${v}"></span>`)).join("");
  renderViewToggles();
  renderLevelChips("library");
  renderInbox();
  if (f.kind === "community") return renderCommunity();
  const q = fold(f.q.trim()).replace(/^#/, "");
  const list = sortItems([...figs(), ...flows()].filter((it) => libKindMatch(it, f) && statusHit(it) && libHit(it, q)));
  const lv = levelList("library", list);
  $("#lb-list").innerHTML = list.length ? lv.html : noMatch("lib-clear");
  $("#lb-count").textContent = lv.count;
}

// ---------- community flows and figures (optional; server/flows.js) ----------
let commBusy = false;

// Library → Community: downloaded flows and figures together.
function renderCommunity() {
  const q = fold(S.libf.q.trim()).replace(/^#/, "");
  const mine = communityItems();
  const list = sortItems(mine.filter((it) => statusHit(it) && libHit(it, q)));
  const checked = getSetting("commChecked", "");
  const lv = levelList("library", list);
  $("#lb-count").textContent = list.length ? lv.count : "";
  const head = `<div class="card">
    <h2>${esc(t("comm_title_all"))}</h2>
    <p class="hint">${esc(t("comm_intro_all"))}</p>
    ${syncConfigured() ? `<button type="button" class="btn primary wide" data-act="comm-get" ${commBusy ? "disabled aria-busy=\"true\"" : ""}>${esc(t(commBusy ? "comm_checking" : checked ? "comm_refresh" : "comm_get"))}</button>
      <p class="hint" aria-live="polite">${esc(checked ? t("comm_checked", { d: stampText(new Date(checked), S.lang) }) : t("comm_never"))}</p>
      ${checked ? `<label class="check"><input type="checkbox" id="comm-auto" ${getSetting("commAuto", false) ? "checked" : ""}><span>${esc(t("comm_auto"))}</span></label>` : ""}`
    : `<p class="alert warn">${esc(t("comm_unavailable"))}</p>`}
  </div>`;
  const empty = `<div class="empty"><p>${esc(t(checked ? "comm_empty_all" : "comm_empty_new"))}</p>
    <div class="row"><button type="button" class="btn" data-act="new-any" aria-haspopup="dialog">${esc(t("new_any"))}</button></div></div>`;
  $("#lb-list").innerHTML = head + (list.length ? lv.html
    : (q || S.libf.status !== "all") && mine.length ? noMatch("lib-clear") : empty);
}

async function pullCommunity(force = false) {
  if (!syncConfigured() || commBusy) return;
  if (!navigator.onLine) return force ? toast(t("comm_offline")) : undefined;
  commBusy = true;
  if (S.libf.kind === "community") renderLibrary();
  try {
    const before = new Set(communityItems().map((i) => i.id));
    // Apps from before shared figures skipped them while moving their cursor on: download everything once again.
    if (getSetting("commCursorV", 1) < 2) setSetting("commCursor", null);
    const full = !getSetting("commCursor", null);
    const { live, gone, cursor } = await fetchCommunity(getSetting("commCursor", null));
    if (full) {
      // A full download lists live items only: drop cached ones that are no longer there.
      const keep = new Set(live.map((f) => itemId(f.id)));
      for (const c of await all("community")) if (!keep.has(c.id)) await remove("community", c.id);
    }
    if (live.length) await put("community", live.map(toItem));
    for (const cid of gone) await remove("community", itemId(cid));
    setSetting("commCursorV", 2);
    setSetting("commCursor", cursor);
    setSetting("commChecked", new Date().toISOString());
    if (force && !getSetting("commAutoSet", false)) {
      setSetting("commAuto", true); // first explicit check turns on "check when the app opens" (can be turned off)
      setSetting("commAutoSet", true);
    }
    await loadCommunity();
    const added = communityItems().filter((i) => !before.has(i.id)).length;
    if (force || added) toast(added ? t("comm_new", { n: added }) : live.length || gone.length ? t("comm_updated") : t("comm_nothing"));
  } catch {
    if (force) toast(t("comm_err"));
  } finally {
    commBusy = false;
    refresh();
    renderSheet();
  }
}

// The sync key identifies you as the author of what you publish (same key as automatic sync).
async function ensureKey() {
  if (S.me?.key && S.me?.sid) return;
  const key = S.me?.key || newKey();
  S.me = { ...S.me, id: S.me?.id || uid(), key, sid: await sidFor(key) };
  setSetting("me", S.me);
}

// Known refusals get their own message; anything else shows the server's code, so a problem can be told apart
// (404 not_found on publish = the Worker has no community flows yet; 500 server = its database misses migration 0002).
function commError(e) {
  const known = { group_only: "group_only", slow_down: "comm_slow", too_many: "comm_too_many", hidden: "comm_hidden", bad_steps: "comm_bad", bad_name: "comm_bad", bad_video: "comm_bad_video" }[e?.message];
  if (known) return t(known);
  // From a local copy (http://localhost…) the live server refuses the request (CORS), which looks like no connection.
  if (!e?.status) return t(location.protocol === "http:" && !/^(127\.0\.0\.1|localhost)$/.test(new URL(syncUrl()).hostname) ? "comm_local" : "comm_err");
  if ((e.status === 404 && e.message === "not_found") || (e.status === 500 && e.message === "server")) return t("comm_not_ready", { x: `${e.status} ${e.message}` });
  return t("comm_err_detail", { x: `${e.status} ${String(e.message).slice(0, 40)}` });
}

// ask: false when the person already chose "Share with the community" in the editor.
async function publishItem(id, { ask = true } = {}) {
  const it = S.items.get(id);
  if (!it || external(it) || it.fromGroup || !["flow", "fig"].includes(it.kind)) return;
  const fig = it.kind === "fig";
  const flow = await sharePayload(it);
  if (!flow) return;
  if (ask && !it.pub && !confirm(t(fig ? "comm_publish_confirm_fig" : "comm_publish_confirm", { x: flow.name, by: flow.by }))) return;
  try {
    await ensureKey();
    let res;
    try {
      res = await publishFlow(flow, S.me.key, it.pub || "");
    } catch (e) {
      // Your shared copy is gone from the server (deleted by a moderator or a server reset): share it again as new.
      if (!(it.pub && e?.status === 404)) throw e;
      delete it.pub;
      res = await publishFlow(flow, S.me.key, "");
    }
    const rec = { ...it, pub: res.id || it.pub, pubAt: new Date().toISOString() };
    await put("items", rec);
    S.items.set(rec.id, rec);
    toast(t(it.pub ? "comm_updated_mine" : "comm_published"));
  } catch (e) {
    toast(commError(e));
  }
  refresh();
  renderSheet();
}

// What a flow or figure of yours sends when shared (community or group): asks for your name if missing, and
// confirms dropping steps or a video link that can't be shared. Returns the cleaned flow, or null if cancelled.
async function sharePayload(it) {
  const fig = it.kind === "fig";
  if (!syncConfigured()) return toast(t("comm_unavailable")), null;
  if (!navigator.onLine) return toast(t("comm_offline")), null;
  if (!S.me?.name) {
    // The author name is needed; ask for it here instead of sending the person to Friends.
    const name = (prompt(t("comm_name_prompt"), "") || "").trim().slice(0, 40);
    if (!name) return toast(t("comm_need_name")), null;
    S.me = { ...S.me, id: S.me?.id || uid(), name };
    setSetting("me", S.me);
    renderFriends();
  }
  const unknown = (it.steps || []).filter((s) => !FIG_IDS.has(s));
  if (unknown.length && !confirm(t("comm_own_steps", { x: unknown.map((s) => nm(S.items.get(s))).join(", ") }))) return null;
  // Only YouTube and Instagram links can be shared (the apps can play them); others stay in your copy only.
  let video = it.video || "";
  try {
    cleanVideo(video);
  } catch {
    if (!confirm(t("comm_video_dropped", { x: platformName(video) || video.slice(0, 40) }))) return null;
    video = "";
  }
  let flow;
  try {
    const base = { name: nm(it), desc: txt(it.desc), level: it.level, video, tag: it.tag || "", by: S.me.name, lang: S.lang };
    flow = cleanFlow(fig ? { ...base, kind: "fig", cat: it.cat }
      : { ...base, type: it.type, steps: (it.steps || []).filter((s) => FIG_IDS.has(s)) });
  } catch (e) {
    return toast(commError(e)), null;
  }
  return flow;
}

async function unpublishItem(id, ask = true) {
  const it = S.items.get(id);
  if (!it?.pub) return true;
  if (ask && !confirm(t("comm_unpublish_confirm", { x: nm(it) }))) return false;
  try {
    await ensureKey();
    await unpublishFlow(it.pub, S.me.key);
  } catch (e) {
    if (e?.status !== 404) {
      toast(commError(e));
      return false;
    }
  }
  const rec = { ...it };
  delete rec.pub;
  delete rec.pubAt;
  await put("items", rec);
  S.items.set(rec.id, rec);
  if (ask) toast(t("comm_unpublished"));
  refresh();
  renderSheet();
  return true;
}

async function reportItem(id) {
  const it = S.items.get(id);
  if (!it?.community) return;
  const reason = prompt(t("comm_report_prompt", { x: nm(it) }), "");
  if (reason === null) return;
  try {
    await ensureKey();
    await reportFlow(it.cid, S.me.key, reason);
  } catch (e) {
    if (e?.status !== 404) return toast(commError(e));
  }
  setSetting("reported", [...new Set([...getSetting("reported", []), it.cid])].slice(-500));
  S.items.delete(id);
  closeSheet();
  refresh();
  toast(t("comm_reported"));
}

// A community flow or figure copied into your own, to edit it your way.
async function copyItem(id) {
  const it = S.items.get(id);
  if (!it) return;
  const fig = it.kind === "fig";
  const rec = { id: "u-" + uid(), kind: fig ? "fig" : "flow", name: nm(it), level: it.level, tag: it.tag || "",
    desc: txt(it.desc), updated: new Date().toISOString(), ...(it.video && { video: it.video }), ...(it.group && { fromGroup: it.group }),
    ...(fig ? { cat: it.cat } : { type: it.type, steps: [...(it.steps || [])] }) };
  await put("items", rec);
  S.items.set(rec.id, rec);
  refresh();
  openSheet({ type: "item", id: rec.id });
  toast(t(fig ? "comm_copied_fig" : "comm_copied"));
}

function communityBox(it) {
  if (it.group) return groupItemBox(it);
  // A copy of something shared in a group: only its author can share it on (the server refuses it too).
  if (it.fromGroup) return `<div class="sync-box"><p class="hint">${esc(t("from_group_note"))}</p></div>`;
  return communityPart(it) + groupShareBox(it);
}

function communityPart(it) {
  if (it.community) {
    return `<div class="sync-box"><p class="hint">${esc(t("comm_by_long", { x: it.by || "?", d: fmtDate(new Date(it.updated).toISOString().slice(0, 10)) }))}</p>
      <p class="hint">${esc(t("comm_check_steps"))}</p>
      <div class="row"><button type="button" class="btn small" data-act="comm-copy" data-id="${esc(it.id)}">${esc(t(it.kind === "fig" ? "comm_copy_fig" : "comm_copy"))}</button>
      <button type="button" class="btn small danger" data-act="comm-report" data-id="${esc(it.id)}">${esc(t("comm_report"))}</button></div></div>`;
  }
  if (!["flow", "fig"].includes(it.kind) || !it.id.startsWith("u-") || !syncConfigured()) return "";
  const title = t(it.kind === "fig" ? "comm_title_figs" : "comm_title");
  if (!it.pub) {
    return `<div class="sync-box"><h3>${esc(title)}</h3><p class="hint">${esc(t("comm_share_hint"))}</p>
      <button type="button" class="btn small" data-act="comm-publish" data-id="${esc(it.id)}">${esc(t("comm_share"))}</button></div>`;
  }
  const stale = (it.updated || "") > (it.pubAt || "");
  return `<div class="sync-box"><h3>${esc(title)}</h3>
    <p class="hint">${esc(t("comm_shared_on", { d: fmtDate(it.pubAt.slice(0, 10)) }))}</p>
    ${stale ? `<p class="alert warn">${esc(t("comm_stale"))}</p>` : ""}
    <div class="row">${stale ? `<button type="button" class="btn small primary" data-act="comm-publish" data-id="${esc(it.id)}">${esc(t("comm_update"))}</button>` : ""}
    <button type="button" class="btn small ghost" data-act="comm-unpublish" data-id="${esc(it.id)}">${esc(t("comm_unpublish"))}</button></div></div>`;
}

function itemOptions(sel = "", kinds = ["fig", "flow"]) {
  const g = (kind, label) => `<optgroup label="${esc(label)}">${sortItems(kind === "fig" ? figs() : flows())
    .map((i) => opt(i.id, nm(i), sel)).join("")}</optgroup>`;
  return kinds.map((k) => g(k, t(k === "fig" ? "tab_figures" : "tab_flows"))).join("");
}

function refHtml(r, preview) {
  const ig = igInfo(r.url);
  const v = videoInfo(r.url);
  const label = r.note || (ig ? t(ig.kind === "reel" ? "ig_reel" : "ig_post") : v ? `${platformName(r.url)} video` : platformName(r.url));
  return `<div class="ref" data-refbox="${esc(r.id)}">
    <div class="ref-top"><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${ig ? IG : v ? PLAY : ""}<span>${esc(label)}</span></a>
      ${preview && v ? `<button type="button" class="btn small ghost" data-act="preview" data-ref="${esc(r.id)}">${esc(t("preview"))}</button>` : ""}
      <button type="button" class="x" data-act="del-ref" data-ref="${esc(r.id)}" aria-label="${esc(t("delete"))}">×</button></div>
    <div class="embed" hidden></div></div>`;
}

function renderInbox() {
  const inbox = S.refs.filter((r) => !r.target || !S.items.has(r.target));
  const el = $("#inbox");
  el.hidden = !inbox.length;
  if (!inbox.length) return;
  el.innerHTML = `<h2>${esc(t("inbox_title", { n: inbox.length }))}</h2><p class="hint">${esc(t("inbox_hint"))}</p>` +
    inbox.map((r) => `${refHtml(r, false)}<div class="inline"><select class="attach" data-change="attach" data-ref="${esc(r.id)}" aria-label="${esc(t("attach_to"))}">
      <option value="">${esc(t("attach_to"))}</option>${itemOptions()}</select>
      <button type="button" class="btn small" data-act="ref-new" data-kind="flow" data-ref="${esc(r.id)}">${esc(t("inbox_new_flow"))}</button></div>`).join("");
}

// ---------- full-screen photo ----------
// Focus moves into the photo and comes back to the thumbnail; the sheet behind can't be tabbed to meanwhile.
let zoomOpener = null;
function openZoom(b) {
  const img = b.querySelector("img");
  if (!img) return;
  zoomOpener = b;
  $("#zoom img").src = img.currentSrc || img.src;
  $("#zoom img").alt = b.dataset.name || "";
  $("#zoom").setAttribute("aria-label", t("photo_close"));
  $("#zoom").hidden = false;
  $("#sheet").inert = true;
  $("#zoom").focus({ preventScroll: true });
}
function closeZoom() {
  $("#zoom").hidden = true;
  $("#zoom img").removeAttribute("src");
  $("#sheet").inert = false;
  if (zoomOpener?.isConnected) zoomOpener.focus({ preventScroll: true });
  zoomOpener = null;
}

// ---------- detail / editor sheet ----------
let sheetOpener = null;
// While a sheet is open, the page behind it can't be focused or clicked: Tab stays in the dialog and
// screen readers skip the rest, as aria-modal promises.
const setBackgroundInert = (on) => $$("body > header, body > main, #fab, #tabs").forEach((el) => { el.inert = on; });

function openSheet(state) {
  if ($("#sheet").hidden) sheetOpener = document.activeElement;
  if (["item", "group", "chat"].includes(state.type)) S.msgs.clear(); // board and comments: fresh on each open
  S.sheet = state;
  renderSheet();
  if (state.type === "item") loadCrews();
  $("#sheet").hidden = false;
  document.body.classList.add("locked");
  setBackgroundInert(true);
  $("#sheet .sheet").scrollTop = 0;
  $("#sheet-title")?.focus({ preventScroll: true });
}

function closeSheet() {
  if (S.sheet?.type === "welcome") setSetting("onboarded", true);
  S.sheet = null;
  $("#sheet").hidden = true;
  $("#sheet-body").innerHTML = "";
  document.body.classList.remove("locked");
  setBackgroundInert(false);
  // Back to what opened the sheet (or the same card, if the list was re-rendered meanwhile).
  const back = sheetOpener?.isConnected ? sheetOpener
    : sheetOpener?.dataset?.id ? $$(`[data-act="${sheetOpener.dataset.act}"]`).find((el) => el.dataset.id === sheetOpener.dataset.id && el.offsetParent) : null;
  back?.focus({ preventScroll: true });
  sheetOpener = null;
}

function renderSheet() {
  if (!S.sheet) return;
  const type = S.sheet.type;
  if (type === "item") {
    const it = S.items.get(S.sheet.id);
    if (!it) return closeSheet();
    $("#sheet-body").innerHTML = itemSheet(it);
  } else if (type === "edit") {
    $("#sheet-body").innerHTML = editorSheet(S.sheet.item);
  } else if (type === "library") {
    $("#sheet-body").innerHTML = librarySheet();
  } else if (type === "new") {
    $("#sheet-body").innerHTML = newSheet();
  } else if (type === "friend") {
    const fr = S.friends.find((f) => f.id === S.sheet.id);
    if (!fr) return closeSheet();
    $("#sheet-body").innerHTML = friendSheet(fr);
  } else if (type === "partner") {
    $("#sheet-body").innerHTML = partnerSheet(S.sheet.name);
  } else if (type === "incoming") {
    $("#sheet-body").innerHTML = incomingSheet(S.sheet.snap);
  } else if (type === "welcome") {
    $("#sheet-body").innerHTML = welcomeSheet();
  } else if (type === "shared") {
    const r = S.refs.find((x) => x.id === S.sheet.ref);
    if (!r) return closeSheet();
    $("#sheet-body").innerHTML = sharedSheet(r);
  } else if (type === "group") {
    const html = groupSheet(S.sheet.id);
    if (!html) return closeSheet();
    $("#sheet-body").innerHTML = html;
  } else if (type === "chat") {
    const html = chatSheet(S.sheet.id, S.sheet.t || "");
    if (!html) return closeSheet();
    $("#sheet-body").innerHTML = html;
  } else if (type === "group-new") {
    if (!$("#group-name")) $("#sheet-body").innerHTML = groupNewSheet();
    else $$('#sheet-body [data-act="group-create"]').forEach((b) => { b.disabled = groupBusy; });
  } else if (type === "group-join") {
    if (!$("#group-member")) $("#sheet-body").innerHTML = groupJoinSheet();
    else $$('#sheet-body [data-act="group-join"]').forEach((b) => { b.disabled = groupBusy; });
  } else if (type === "link") {
    $("#sheet-body").innerHTML = sheetTop(t("share_title")) + `<p class="hint">${esc(t("link_manual"))}</p>
      <textarea readonly rows="5" class="mono" data-act-select>${esc(S.sheet.url)}</textarea>`;
  }
}

const sheetTop = (title) => `<div class="sheet-top"><h2 id="sheet-title" tabindex="-1">${esc(title)}</h2>
  <button type="button" class="x big" data-act="close" aria-label="${esc(t("close"))}">×</button></div>`;

function itemSheet(it) {
  const p = prog(it.id);
  const pr = S.practice.get(it.id);
  const refs = S.refs.filter((r) => r.target === it.id);
  const usedIn = it.kind === "fig" ? flows().filter((fl) => stepsOf(fl).includes(it.id)) : [];
  const seed = SEED_BY_ID.has(it.id);
  const edited = seed && SEED_BY_ID.get(it.id) !== it;
  const steps = it.kind === "flow" ? stepsOf(it) : [];
  return sheetTop(nm(it)) + `
    <p class="hint">${esc(it.kind === "fig" ? t("cat_" + it.cat) : t("ft_" + it.type))} · ${esc(t.list("levels")[it.level])} ${dots(it.level)}</p>
    ${it.kind === "flow" ? videoHtml(it) + myVideoHtml(it) + galleryHtml(it) : galleryHtml(it) + videoHtml(it) + myVideoHtml(it)}
    ${it.type === "pop" ? `<p class="alert warn" role="note"><b>⚠ ${esc(t("pop_safety_title"))}</b> ${esc(t("pop_safety"))}${it.safety ? " " + esc(txt(it.safety)) : ""}</p>` : ""}
    ${it.desc ? `<p class="desc">${esc(txt(it.desc))}</p>` : ""}
    ${it.kind === "flow" ? (steps.length ? `<ol class="steps-list">${steps.map((id) =>
      `<li><button type="button" class="link" data-act="open" data-id="${esc(id)}">${esc(nm(S.items.get(id)))}</button> ${pill(st(id))}</li>`).join("")}</ol>`
      : `<p class="alert warn">${esc(t("no_steps"))}</p>`) : ""}
    <p class="hint">${esc(t("status_hint"))}</p>
    ${ROLES.map((r) => `<fieldset class="${S.roles.includes(r) ? "" : "muted"}"><legend>${esc(t("role_" + r))}</legend>
      <div class="status-seg">${STATUS.map((v) => `<button type="button" class="s${v}" data-act="status" data-id="${esc(it.id)}" data-role="${r}" data-v="${v}" aria-pressed="${p[r] === v}">${esc(statusName(v))}</button>`).join("")}</div></fieldset>`).join("")}
    <p class="hint">${esc(pr ? t("practiced_last", { n: pr.count, d: fmtDate(pr.last) }) : t("never_practiced"))}</p>
    ${friendsOnItem(it.id)}
    ${crewOnItem(it.id)}
    <div class="row">
      <button type="button" class="btn primary" data-act="log-today" data-id="${esc(it.id)}">${esc(t("log_today"))}</button>
      <button type="button" class="btn ghost" data-act="fav" data-id="${esc(it.id)}" aria-pressed="${p.fav}">${p.fav ? "★" : "☆"} ${esc(t("fav"))}</button>
    </div>
    <label class="mt"><span>${esc(t("notes"))}</span><textarea id="item-notes" data-id="${esc(it.id)}" rows="3" placeholder="${esc(t("notes_ph"))}">${esc(p.notes)}</textarea></label>
    <h3>${IG} Instagram</h3>
    <a class="btn ig" href="${esc(tagUrl(tagOf(it)))}" target="_blank" rel="noopener noreferrer">${esc(t("search_ig"))} #${esc(tagOf(it))}</a>
    <div class="refs">${refs.map((r) => refHtml(r, true)).join("") || `<p class="hint">${esc(t("no_refs"))}</p>`}</div>
    <div class="inline"><input id="ref-url" type="url" inputmode="url" autocomplete="off" placeholder="${esc(t("ref_ph"))}" aria-label="${esc(t("ref_label"))}">
      <button type="button" class="btn small" data-act="add-ref" data-id="${esc(it.id)}">${esc(t("add"))}</button></div>
    <p class="hint">${esc(t("ref_hint"))}</p>
    ${treeHtml(it)}
    ${usedIn.length ? `<h3>${esc(t("used_in"))}</h3><div class="row">${usedIn.map((fl) =>
      `<button type="button" class="chip" data-act="open" data-id="${esc(fl.id)}">${esc(nm(fl))}</button>`).join("")}</div>` : ""}
    ${communityBox(it)}
    ${chatCardBox(it)}
    ${external(it) ? "" : `<div class="row end">
      <button type="button" class="btn ghost small" data-act="edit" data-id="${esc(it.id)}">${esc(t("edit"))}</button>
      ${edited ? `<button type="button" class="btn ghost small" data-act="reset-item" data-id="${esc(it.id)}">${esc(t("reset"))}</button>` : ""}
      <button type="button" class="btn danger small" data-act="del-item" data-id="${esc(it.id)}">${esc(t(seed ? "hide" : "delete"))}</button>
    </div>`}`;
}

// A tree of figures (roadmap §9a, §9c): in a figure's sheet, the figures your flows go to from it (built-in, your own,
// tracked community and group flows), each with its status and the flows that teach the move. *Tree* shows a second
// level (what follows each of those) as nested lists; the choice is remembered on the device.
const TREE_KIDS = 5; // second-level figures shown per branch before "+n more"
function treeHtml(it) {
  if (it.kind !== "fig") return "";
  const figIds = new Set(figs().map((f) => f.id));
  const tree = figureTree(it.id, flows().map((fl) => ({ id: fl.id, steps: stepsOf(fl) })), (id) => figIds.has(id));
  const asTree = getSetting("treeView", "list") === "tree";
  const openLink = (id) => `<button type="button" class="link" data-act="open" data-id="${esc(id)}">${esc(nm(S.items.get(id)))}</button>`;
  const via = (ids) => `<span class="hint">${esc(t("tree_via"))} ${ids.slice(0, 3).map(openLink).join(", ")}${ids.length > 3 ? " " + esc(t("tree_more", { n: ids.length - 3 })) : ""}</span>`;
  const kids = (n) => {
    if (!n.next.length) return `<p class="hint tree-end">${esc(t("tree_leaf"))}</p>`;
    const more = n.next.length - TREE_KIDS;
    return `<ul class="tree-kids">${n.next.slice(0, TREE_KIDS).map((m) => `<li>${openLink(m.id)} ${pill(st(m.id))}</li>`).join("")}
      ${more > 0 ? `<li class="hint">${esc(t("tree_more", { n: more }))}</li>` : ""}</ul>`;
  };
  const list = tree.length ? `<ul class="tree-list${asTree ? " tree-deep" : ""}">${tree.map((n) => `<li>${openLink(n.id)} ${pill(st(n.id))}
      ${via(n.via)}${asTree ? kids(n) : ""}</li>`).join("")}</ul>` : `<p class="hint">${esc(t("tree_none"))}</p>`;
  const tog = tree.length ? `<div class="seg2" role="group" aria-label="${esc(t("tree_show"))}">${["list", "tree"].map((v) =>
    `<button type="button" class="btn small" data-act="tree-view" data-v="${v}" aria-pressed="${(v === "tree") === asTree}">${esc(t("tree_" + v))}</button>`).join("")}</div>` : "";
  return `<div class="tree-head"><h3>${esc(t("tree_title"))}</h3>${tog}</div>${asTree && tree.length ? `<p class="hint">${esc(t("tree_hint", { x: nm(it) }))}</p>` : ""}${list}
    <div class="row"><button type="button" class="btn small ghost" data-act="tree-new" data-id="${esc(it.id)}">${esc(t("tree_new"))}</button></div>`;
}

// A video clip of your own saved before 2026-12-03 (adding new ones was removed): still played from the phone
// (a blob: URL), never uploaded, and it can be deleted.
function myVideoHtml(it) {
  if (it.community) return "";
  const v = myVideo(it.id);
  if (!v) return "";
  return `<figure class="my-video"><video src="${esc(v.url)}" controls playsinline preload="metadata" aria-label="${esc(t("my_video"))}: ${esc(nm(it))}"></video>
    <figcaption>${esc(t("my_video"))} · ${esc(fmtDate(v.added?.slice(0, 10)))} · ${esc(t("my_video_local"))}
      <button type="button" class="x" data-act="del-video" data-id="${esc(it.id)}" aria-label="${esc(t("delete"))}">×</button></figcaption></figure>`;
}

// A link shared to AcroLog (Instagram, YouTube or any app → Share → AcroLog).
function sharedSheet(r) {
  return sheetTop(t("shared_title")) + `${refHtml(r, true)}
    <p class="hint">${esc(t("shared_hint"))}</p>
    <button type="button" class="btn primary wide" data-act="ref-new" data-kind="flow" data-ref="${esc(r.id)}">${esc(t("shared_new_flow"))}</button>
    <button type="button" class="btn wide mt" data-act="ref-new" data-kind="fig" data-ref="${esc(r.id)}">${esc(t("shared_new_fig"))}</button>
    <label class="mt"><span>${esc(t("attach_to"))}</span><select class="attach" data-change="attach" data-ref="${esc(r.id)}">
      <option value="">—</option>${itemOptions()}</select></label>
    <button type="button" class="btn ghost wide mt" data-act="close">${esc(t("shared_keep"))}</button>`;
}

// A photo that opens full screen: a real button, so it can be reached with Tab and opened with Enter or Space.
const zoomable = (src, name, attrs = "") => `<button type="button" class="zoom-btn" data-act="zoom" data-name="${esc(name)}" aria-label="${esc(t("photo_zoom", { name }))}"><img src="${esc(src)}" alt=""${attrs}></button>`;

// Photo strip: your own photos (deletable) + credited reference photos + an "Add photo" tile.
function galleryHtml(it) {
  const mine = myPhotos(it.id).map((p) => `<figure class="mine">${zoomable(p.url, nm(it))}
      <figcaption>${esc(t("my_photo"))} · ${esc(fmtDate(p.added?.slice(0, 10)))}
      <button type="button" class="x" data-act="del-photo" data-photo="${esc(p.id)}" aria-label="${esc(t("delete"))}">×</button></figcaption></figure>`);
  const refs = refPhotos(it.id).map((p) => `<figure>${zoomable(p.src, nm(it), ' loading="lazy"')}
      <figcaption><span>${esc(t("photo_credit"))}: ${link(p.page, p.author || "Wikimedia Commons")}, ${link(p.licenseUrl, p.license)}</span></figcaption></figure>`);
  const yt = ytThumb(it.video);
  const frame = yt ? [`<figure>${zoomable(yt, nm(it), ' loading="lazy" referrerpolicy="no-referrer"')}
      <figcaption><span>${esc(t("thumb_credit"))}${it.ap ? ` · ${link(ACROPEDIA_BASE + encodeURIComponent(it.ap) + "/", "Acropedia")}` : ""}</span></figcaption></figure>`] : [];
  const add = `<label class="add-photo"><input type="file" accept="image/*" data-change="add-photo" data-id="${esc(it.id)}">
      <span>＋</span>${esc(t("add_photo"))}</label>`;
  return `<div class="photos">${[...mine, ...refs, ...frame].join("")}${add}</div>`;
}

// Crew-wide view: members of your groups who show their progress there and have this one ("who in my groups can
// base / fly this?"). Filled in place once loadCrews() has the groups' crew progress, so typing in Notes is not lost.
function crewOnItem(id) {
  const crews = S.groups.filter((g) => S.crew.has(g.id)).map((g) => ({ gid: g.id, gname: g.name, list: S.crew.get(g.id) }));
  const xs = crewOn(crews, id);
  if (!xs.length) return `<div id="crew-on" data-id="${esc(id)}"></div>`;
  const role = (x, r) => (x[r] ? `${t("role_" + r)[0]} ${statusName(x[r])}` : "");
  return `<div class="friends-on" id="crew-on" data-id="${esc(id)}"><span class="hint">${esc(t("crew_on_item"))}</span>${xs.map((x) => {
    const where = x.groups.map((g) => g.gname).join(", ");
    return `<button type="button" class="chip" data-act="group" data-id="${esc(x.groups[0].gid)}" aria-label="${esc(t("crew_on_chip", { x: x.name, g: where }))}">
      <span class="dot s${x.best}"></span>${esc(x.name)} <small>${esc([role(x, "base"), role(x, "flyer")].filter(Boolean).join(" · "))} · ${esc(where)}</small></button>`;
  }).join("")}</div>`;
}

function paintCrewOn() {
  const box = $("#crew-on");
  if (box && S.sheet?.type === "item" && box.dataset.id === S.sheet.id) box.outerHTML = crewOnItem(S.sheet.id);
}

// Crew progress of all your groups, for crewOnItem(). Read-only requests, at most once every 5 minutes per group
// (opening a group sheet refreshes it too). A Worker without migration 0005 just shows nothing here.
const CREW_TTL = 5 * 60e3;
const crewAt = new Map();
let crewLoading = null;
function loadCrews() {
  if (crewLoading || !syncConfigured() || !S.me?.key || !S.groups.length) return crewLoading;
  const due = S.groups.filter((g) => Date.now() - (crewAt.get(g.id) || 0) > CREW_TTL).slice(0, 20);
  if (!due.length) return null;
  crewLoading = Promise.all(due.map((g) => loadCrew(g.id))).finally(() => {
    crewLoading = null;
    paintCrewOn();
  });
  return crewLoading;
}

// Friends' status on one figure or flow ("who can help me with this?").
function friendsOnItem(id) {
  const xs = S.friends.filter((f) => f.p?.[id] && (f.p[id][0] || f.p[id][1]));
  if (!xs.length) return "";
  const role = (f, i, r) => (f.roles.includes(r) && f.p[id][i] ? `${t("role_" + r)[0]} ${statusName(f.p[id][i])}` : "");
  return `<div class="friends-on"><span class="hint">${esc(t("friends_on_item"))}</span>${xs.map((f) =>
    `<button type="button" class="chip" data-act="friend" data-id="${esc(f.id)}"><span class="dot s${Math.max(f.p[id][0], f.p[id][1])}"></span>${esc(f.name)}
      <small>${esc([role(f, 0, "base"), role(f, 1, "flyer")].filter(Boolean).join(" · "))}</small></button>`).join("")}</div>`;
}

// ---------- Acropedia library ----------
const AP_TAGS = ["spin / roll", "star", "whip / pop", "reverse", "throne", "mermaid", "bird", "high / standing", "group (3+)", "shoulder", "bicep", "hand-to-hand", "foot-to-hand"];

async function loadAP() {
  if (!S.AP) S.AP = (await import("./acropedia.js")).AP;
  return S.AP;
}

function apVideo(code) {
  if (!code) return "";
  if (code.startsWith("y:")) return `https://www.youtube.com/watch?v=${code.slice(2)}`;
  if (code.startsWith("i:")) return `https://www.instagram.com/${code.slice(2)}/`;
  return code;
}

const trackedFlow = (apId) => flows().find((f) => f.ap === apId);

function librarySheet() {
  const n = S.AP?.length || 0;
  return sheetTop(t("lib_title")) + `
    <p class="hint">${esc(t("lib_sheet_hint", { n: n.toLocaleString(S.lang) }))}</p>
    <input id="lib-q" type="search" autocomplete="off" value="${esc(S.lib.q)}" placeholder="${esc(t("lib_search"))}" aria-label="${esc(t("lib_search"))}">
    <div class="filters mt">${["", ...AP_TAGS].map((g) => `<button type="button" class="chip" data-act="lib-tag" data-v="${esc(g)}" aria-pressed="${S.lib.tag === g}">${esc(g || t("all"))}</button>`).join("")}</div>
    <label class="check"><input type="checkbox" id="lib-thumbs" ${S.thumbs ? "checked" : ""}><span>${esc(t("thumbs_label"))}</span></label>
    <div id="lib-list">${libList()}</div>
    <p class="hint">${esc(t("lib_credit"))} ${link(ACROPEDIA_ALL, "Acropedia · AcroLove")}</p>`;
}

function libList() {
  if (!S.AP) return `<p class="hint">…</p>`;
  const q = S.lib.q.trim().toLowerCase();
  const xs = S.AP.filter(([, name, fam, tags]) => (!S.lib.tag || tags.split("|").includes(S.lib.tag))
    && (!q || name.toLowerCase().includes(q) || fam.includes(q)));
  const rows = xs.slice(0, S.lib.n).map(([id, name, fam, tags, code]) => {
    const url = apVideo(code);
    const v = videoInfo(url);
    const mine = trackedFlow(id);
    const thumb = ytThumb(url);
    const sub = [fam && fam !== name.toLowerCase() ? `${t("lib_family")}: ${fam}` : "", tags.split("|").filter(Boolean).join(", "), url ? platformName(url) : ""].filter(Boolean);
    return `<div class="lib-row${thumb ? " has-thumb" : ""}">
      ${thumb ? `<img class="thumb" src="${esc(thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}
      <b>${esc(name)}</b><span class="hint">${esc(sub.join(" · "))}</span>
      <div class="row">
        ${v ? `<button type="button" class="btn small ghost" data-act="lib-play" data-ap="${esc(id)}">▶ ${esc(t("play_video"))}</button>` : url ? link(url, t("watch_on", { x: platformName(url) })) : ""}
        ${link(ACROPEDIA_BASE + encodeURIComponent(id) + "/", "Acropedia")}
        ${mine ? `<button type="button" class="btn small" data-act="open" data-id="${esc(mine.id)}">✓ ${esc(t("lib_in_flows"))}</button>`
          : `<button type="button" class="btn small" data-act="lib-track" data-ap="${esc(id)}">＋ ${esc(t("lib_track"))}</button>`}
      </div>
      <div class="embed" hidden></div>
    </div>`;
  }).join("");
  const more = xs.length > S.lib.n ? `<button type="button" class="btn wide" data-act="lib-more">${esc(t("lib_more", { n: xs.length - S.lib.n }))}</button>` : "";
  return `<p class="hint">${esc(t("lib_count", { n: xs.length }))}</p>${rows || `<p class="hint">${esc(t("none_match"))}</p>`}${more}`;
}

async function trackAP(apId) {
  const a = (await loadAP()).find((x) => x[0] === apId);
  if (!a) return null;
  const have = trackedFlow(apId);
  if (have) return have;
  const rec = { id: "ap-" + apId, kind: "flow", type: "washing", level: 3, name: a[1], steps: [], tag: "acroyogawashingmachine",
    ap: apId, updated: new Date().toISOString(), ...(a[4] && { video: apVideo(a[4]) }) };
  await put("items", rec);
  S.items.set(rec.id, rec);
  return rec;
}

// ---------- friends (no server: progress travels inside a link) ----------
function myNames() {
  const out = [];
  for (const it of S.items.values()) if (!SEED_BY_ID.has(it.id)) out.push([it.id, nm(it)]);
  return out;
}

const mySnap = () => buildSnap({
  me: { ...S.me, sync: syncOn() }, roles: S.roles, progress: S.progress, sessions: S.sessions, names: myNames(),
  stats: { sessions: S.sessions.length, minutes: totals(S.sessions).minutes, streak: streakWeeks(S.sessions) },
  includeSessions: getSetting("shareSessions", true)
});

// Your progress as a group sees it: statuses and totals, never your sync id or sessions (server/groups.js drops them too).
const groupSnapNow = () => buildSnap({
  me: { ...S.me, sync: false }, roles: S.roles, progress: S.progress, sessions: [], names: myNames(),
  stats: { sessions: S.sessions.length, minutes: totals(S.sessions).minutes, streak: streakWeeks(S.sessions) },
  includeSessions: false
});

const myLink = async () => `${location.origin}${location.pathname}#${SNAP_KEY}${await encodeSnap(mySnap())}`;

// ---------- automatic sync (optional; server/worker.js) ----------
// Upload: a few seconds after a change, and when the app goes to the background. Download: when the app
// opens, comes back online, or you open Friends (at most every 2 minutes unless you tap Refresh).
const syncOn = () => !!(S.sync && syncConfigured() && S.me?.id && S.me?.key && S.me?.sid);
const SYNC_DELAY = 8000;
let pushTimer = null, lastPull = 0, syncing = false;

function schedulePush() {
  if (!syncOn()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushMine, SYNC_DELAY);
}

// Shared progress in groups: one upload updates every group where you show it, a few seconds after a change.
let groupPushTimer = null;
const groupProgressOn = () => syncConfigured() && !!S.me?.key && Object.keys(S.gprog).some((id) => S.groups.some((g) => g.id === id));
function scheduleGroupPush(ms = SYNC_DELAY) {
  if (!groupProgressOn()) return;
  clearTimeout(groupPushTimer);
  groupPushTimer = setTimeout(pushGroupProgress, ms);
}

async function pushGroupProgress() {
  clearTimeout(groupPushTimer);
  groupPushTimer = null;
  if (!groupProgressOn() || !navigator.onLine) return;
  try {
    await pushProgress(groupSnapNow(), S.me.key);
  } catch (e) {
    if (e.status === 429) return scheduleGroupPush(12000);
    if (e.message === "not_sharing") { S.gprog = {}; setSetting("gprog", S.gprog); }
  }
}

async function pushMine() {
  clearTimeout(pushTimer);
  pushTimer = null;
  if (!syncOn() || !S.me.name || !navigator.onLine) return;
  try {
    await pushSnap(mySnap(), S.me.key);
    setSetting("lastPush", new Date().toISOString());
    setSetting("syncErr", "");
  } catch (e) {
    if (e.status === 429) return schedulePush();
    setSetting("syncErr", String(e.message || e));
  }
  renderFriends();
}

async function pullFriends(force = false) {
  // Only friends whose last link carried a sync id (they had sync on) can be fetched.
  const syncing_ = S.friends.filter((f) => f.sy);
  if (!syncOn() || !syncing_.length || syncing || !navigator.onLine) {
    if (force && syncOn() && !syncing_.length) toast(t("sync_no_friends"));
    return;
  }
  if (!force && Date.now() - lastPull < 120000) return;
  syncing = true;
  lastPull = Date.now();
  try {
    const got = await pullSnaps(syncing_.map((f) => f.sy));
    const updated = [];
    for (const [sid, raw] of Object.entries(got)) {
      let snap;
      try { snap = validateSnap(raw); } catch { continue; }
      const old = S.friends.find((f) => f.sy === sid);
      // The snapshot must belong to the same person (profile id) and be newer.
      if (!old || snap.id !== old.id || snap.at <= old.at) continue;
      const rec = { ...snap, sy: snap.sy || sid, alias: old.alias, received: new Date().toISOString() };
      await put("friends", rec);
      S.friends = [rec, ...S.friends.filter((f) => f.id !== old.id)];
      updated.push(snap.name);
    }
    S.friends.sort((a, b) => (b.at || "").localeCompare(a.at || ""));
    setSetting("lastPull", new Date().toISOString());
    setSetting("syncErr", "");
    if (updated.length) {
      refresh();
      renderSheet();
      toast(t("sync_updated", { x: updated.join(", ") }));
    } else if (force) toast(t("sync_nothing"));
  } catch (e) {
    setSetting("syncErr", String(e.message || e));
    if (force) toast(t("sync_err"));
  } finally {
    syncing = false;
    renderFriends();
  }
}

async function setSync(on) {
  if (on) {
    if (!S.me?.name) return toast(t("me_needed"));
    const key = S.me.key || newKey();
    S.me = { ...S.me, key, sid: await sidFor(key) };
    setSetting("me", S.me);
    S.sync = true;
    setSetting("sync", true);
    await pushMine();
    await pullFriends(true);
  } else {
    S.sync = false;
    setSetting("sync", false);
    clearTimeout(pushTimer);
    try {
      if (S.me?.sid && syncConfigured()) await deleteSnap(S.me.sid, S.me.key);
      toast(t("sync_off_done"));
    } catch {
      toast(t("sync_off_offline"));
    }
    renderFriends();
  }
}

function syncHtml() {
  if (!syncConfigured()) return "";
  const err = getSetting("syncErr", "");
  const push = getSetting("lastPush", ""), pull = getSetting("lastPull", "");
  const when = (iso) => (iso ? stampText(new Date(iso), S.lang) : "–");
  return `<div class="sync-box">
    <label class="check"><input type="checkbox" id="sync-on" ${S.sync ? "checked" : ""}><span><b>${esc(t("sync_label"))}</b></span></label>
    <p class="hint">${esc(t("sync_hint"))}</p>
    ${S.sync ? `<p class="${err ? "alert err" : "hint"}">${esc(err ? t("sync_err") : t("sync_status", { a: when(push), b: when(pull) }))}</p>
      <button type="button" class="btn small" data-act="sync-now">${esc(t("sync_refresh"))}</button>` : ""}
  </div>`;
}

async function shareMine() {
  if (!S.me?.name) return toast(t("me_needed"));
  const url = await myLink();
  const text = t("share_text", { name: S.me.name });
  try {
    if (navigator.share) {
      await navigator.share({ title: "AcroLog", text, url });
    } else {
      await navigator.clipboard.writeText(url);
      toast(t("link_copied"));
    }
  } catch (e) {
    if (e?.name === "AbortError") return;
    openSheet({ type: "link", url });
  }
  setSetting("lastShared", new Date().toISOString());
  renderFriends();
}

async function copyMine() {
  if (!S.me?.name) return toast(t("me_needed"));
  const url = await myLink();
  try {
    await navigator.clipboard.writeText(url);
    toast(t("link_copied"));
  } catch {
    openSheet({ type: "link", url });
  }
  setSetting("lastShared", new Date().toISOString());
  renderFriends();
}

// A link someone sent you (opened, shared to AcroLog or pasted).
async function receiveSnap(code) {
  goto("friends");
  let snap;
  try {
    snap = await decodeSnap(code);
  } catch {
    return toast(t("friend_bad"));
  }
  if (snap.id === S.me?.id) return toast(t("friend_self"));
  const old = S.friends.find((f) => f.id === snap.id);
  if (old && old.at >= snap.at) {
    goto("friends");
    openSheet({ type: "friend", id: old.id });
    return toast(t("friend_same"));
  }
  if (old) {
    await saveFriend({ ...snap, alias: old.alias });
    goto("friends");
    openSheet({ type: "friend", id: snap.id });
    return toast(t("friend_updated", { x: snap.name, d: fmtDate(snap.at.slice(0, 10)) }));
  }
  goto("friends");
  openSheet({ type: "incoming", snap });
}

async function saveFriend(fr) {
  const rec = { ...fr, received: new Date().toISOString() };
  await put("friends", rec);
  S.friends = [rec, ...S.friends.filter((f) => f.id !== rec.id)].sort((a, b) => (b.at || "").localeCompare(a.at || ""));
  refresh();
}

const solidCount = (fr) => Object.values(fr.p || {}).filter((v) => Math.max(v[0], v[1]) >= 3).length;

function kpiRow(xs) {
  return `<div class="kpis">${xs.map(([v, l]) => `<div class="kpi"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join("")}</div>`;
}

function friendKpis(fr) {
  return kpiRow([
    [fr.stats.sessions, t("kpi_sessions")],
    [numText(fr.stats.minutes / 60, S.lang, fr.stats.minutes >= 600 ? 0 : 1), t("kpi_hours")],
    [fr.stats.streak, t("kpi_streak")],
    [solidCount(fr), t("kpi_solid_any")]
  ]);
}

function renderFriends() {
  const me = S.me;
  const changed = getSetting("changed", "");
  const shared = getSetting("lastShared", "");
  const stale = shared && changed > shared;
  $("#me-card").innerHTML = !me?.name || S.editingMe ? `
    <h2>${esc(t("me_title"))}</h2>
    <p class="hint">${esc(t("me_intro"))}</p>
    <label><span>${esc(t("me_name"))}</span><input id="me-name" value="${esc(me?.name || "")}" maxlength="40" autocomplete="nickname"></label>
    <label><span>${esc(t("me_note"))}</span><input id="me-note" value="${esc(me?.note || "")}" maxlength="120" placeholder="${esc(t("me_note_ph"))}"></label>
    <button type="button" class="btn primary wide" data-act="me-save">${esc(t("save"))}</button>`
    : `<div class="sess-top"><h2>${esc(me.name)}</h2><button type="button" class="btn small ghost" data-act="me-edit">${esc(t("edit"))}</button></div>
    ${me.note ? `<p class="hint">${esc(me.note)}</p>` : ""}
    ${syncHtml()}
    ${stale && !syncOn() ? `<p class="alert warn">${esc(t("share_stale", { d: fmtDate(shared.slice(0, 10)) }))}</p>`
      : `<p class="hint">${esc(shared ? t("share_last", { d: fmtDate(shared.slice(0, 10)) }) : t("share_never"))}</p>`}
    <div class="row">
      <button type="button" class="btn primary" data-act="share-me">${esc(t(shared ? "share_update" : "share_btn"))}</button>
      <button type="button" class="btn ghost" data-act="copy-me">${esc(t("copy_link"))}</button>
    </div>
    <label class="check mt"><input type="checkbox" id="share-sessions" ${getSetting("shareSessions", true) ? "checked" : ""}><span>${esc(t("share_sessions"))}</span></label>
    <p class="hint">${esc(t("share_what"))}</p>`;

  const fq = fold(S.friendQ.trim());
  $("#friend-q").hidden = S.friends.length + S.sessions.length === 0;
  const shown = S.friends.filter((fr) => hits(fq, fr.name, fr.alias, fr.note));
  $("#friends").innerHTML = shown.map((fr) => {
    const tg = together(S.sessions, fr.alias || fr.name);
    const sub = [t("as_of", { d: fmtDate(fr.at.slice(0, 10)) }), tg.sessions.length ? t("n_together", { n: tg.sessions.length }) : ""].filter(Boolean);
    const old = daysAgo(fr.at) > 30;
    return `<button type="button" class="item${old ? "" : " s3"}" data-act="friend" data-id="${esc(fr.id)}">
      <span class="item-top"><b>${esc(fr.name)}</b><span class="hint">${esc(fr.roles.map((r) => t("role_" + r)).join(" + "))}</span></span>
      <span class="item-sub">${esc(sub.join(" · "))}</span>
      <span class="item-sub">${esc(t("friend_line", { s: solidCount(fr), n: fr.stats.sessions }))}</span></button>`;
  }).join("") || `<p class="hint">${esc(t(fq && S.friends.length ? "none_match" : "friends_none"))}</p>`;

  const counts = new Map();
  S.sessions.forEach((s) => (s.partners || []).forEach((p) => {
    const k = p.trim();
    if (!k || friendOf(k)) return;
    const c = counts.get(k.toLocaleLowerCase()) || { name: k, n: 0, last: "" };
    c.n++;
    if (s.date > c.last) c.last = s.date;
    counts.set(k.toLocaleLowerCase(), c);
  }));
  const ps = [...counts.values()].filter((p) => hits(fq, p.name)).sort((a, b) => b.n - a.n);
  $("#log-partners").innerHTML = ps.map((p) => `<button type="button" class="item" data-act="partner" data-name="${esc(p.name)}">
      <span class="item-top"><b>${esc(p.name)}</b><span class="hint">${esc(t(p.n === 1 ? "n_session" : "n_sessions", { n: p.n }))}</span></span>
      <span class="item-sub">${esc(t("last_on", { d: fmtDate(p.last) }))}</span></button>`).join("")
    || `<p class="hint">${esc(t(fq && counts.size ? "none_match" : "no_partners"))}</p>`;
  renderGroups();
}

// ---------- groups (practice crews; optional, needs the sync Worker: server/groups.js) ----------
// Kept locally: id, invite secret (to show the invite link again), name, your role and the member count.
function cleanGroups(list) {
  return (Array.isArray(list) ? list : []).filter((g) => g && GID_RE.test(g.id || "") && SECRET_RE.test(g.secret || ""))
    .slice(0, GLIMITS.joined).map((g) => ({ id: g.id, secret: g.secret, name: cleanGroupName(g.name) || "?",
      role: g.role === "owner" ? "owner" : "member", count: Math.min(GLIMITS.members, Math.max(1, Math.floor(Number(g.count)) || 1)),
      old: g.old === true })); // old: the organiser made a new invite link since you saved this one
}

function saveGroups() {
  S.groups = cleanGroups(S.groups);
  setSetting("groups", S.groups);
}

function rememberGroup(id, secret, g) {
  const rest = S.groups.filter((x) => x.id !== id);
  S.groups = [...rest, { id, secret, name: g.name, role: g.role, count: g.members?.length || 1 }];
  S.groupView.set(id, g);
  saveGroups();
}

async function forgetGroup(id) {
  dropThreads(id);
  S.groups = S.groups.filter((g) => g.id !== id);
  S.groupView.delete(id);
  S.crew.delete(id);
  S.unread.delete(id);
  S.lastMsg.delete(id);
  S.threads.delete(id);
  crewAt.delete(id);
  if (S.gprog[id]) { delete S.gprog[id]; setSetting("gprog", S.gprog); }
  saveGroups();
  await storeGroupItems(id, []);
  for (const it of [...S.items.values()].filter((i) => gshareOf(i.id)[id])) await setGshare(it, id, null);
  await loadCommunity();
  refresh();
}

const groupLink = (g) => inviteLink(`${location.origin}${location.pathname}`, g.id, g.secret);

function groupError(e) {
  const known = { slow_down: "comm_slow", too_many: "group_too_many", full: "group_full", bad_secret: "group_bad_link",
    bad_invite: "group_bad_link", bad_text: "msg_empty", not_found: "group_gone", not_member: "group_not_member", bad_name: "group_need_name", bad_member: "group_need_name" }[e?.message];
  if (known) return t(known);
  return e?.status ? t("comm_err_detail", { x: e.message }) : t("group_err");
}

function renderGroups() {
  paintUnreadTab();
  const card = $("#groups-card");
  card.hidden = !syncConfigured();
  if (card.hidden) return;
  const named = !!S.me?.name;
  card.innerHTML = `<h2>${esc(t("groups_title"))}</h2>
    <p class="hint">${esc(t("groups_intro"))}</p>
    <div class="items">${S.groups.map((g) => `<button type="button" class="item" data-act="group" data-id="${esc(g.id)}">
      <span class="item-top"><span><b>${esc(g.name)}</b>${S.unread.get(g.id) ? ` <span class="badge new">${esc(t("group_unread", { n: S.unread.get(g.id) }))}</span>` : ""}</span>${g.role === "owner" ? `<span class="hint">${esc(t("group_owner"))}</span>` : ""}</span>
      <span class="item-sub">${esc(t("group_members", { n: g.count }))}</span></button>`).join("")
      || `<p class="hint">${esc(t("groups_none"))}</p>`}</div>
    ${S.groups.length ? `<button type="button" class="btn wide mt" data-goto="chats">${esc(t("groups_to_chats"))}${chatsNew() ? ` <span class="badge new">${esc(t("group_unread", { n: chatsNew() }))}</span>` : ""}</button>` : ""}
    ${S.groups.length ? `<label class="check"><input type="checkbox" id="groups-auto" ${getSetting("groupsAuto", false) ? "checked" : ""}><span>${esc(t("groups_auto"))}</span></label>` : ""}
    ${named ? `<button type="button" class="btn primary wide mt" data-act="group-new" ${groupBusy ? "disabled" : ""}>${esc(t("group_new"))}</button>`
      : `<p class="alert warn">${esc(t("groups_name_first"))}</p>`}
    <div class="inline mt"><input id="group-link" type="url" inputmode="url" autocomplete="off" placeholder="${esc(t("group_link_ph"))}" aria-label="${esc(t("group_link_ph"))}">
      <button type="button" class="btn small" data-act="group-paste">${esc(t("group_join_btn"))}</button></div>`;
}

// Comments by others on shared items since you last opened each thread (Chats tab, §5b), for one group or all.
function itemUnread(gid = null) {
  const seen = getSetting("msgSeen", {}) || {};
  let n = 0;
  for (const [g, list] of S.threads) if (!gid || g === gid) for (const th of list) n += threadUnread(th, seen[threadKey(g, th.target)]);
  return n;
}

// New messages in all chats: group boards and comment threads.
const chatsNew = () => [...S.unread.values()].reduce((a, x) => a + x, 0) + itemUnread();

// A dot on the Chats tab while a group board or a comment thread has new messages (screen readers get the count).
function paintUnreadTab() {
  const b = $('#tabs [data-goto="chats"]');
  if (!b) return;
  const n = chatsNew();
  b.classList.toggle("unread", n > 0);
  let sr = b.querySelector(".sr-only");
  if (!sr) { sr = document.createElement("span"); sr.className = "sr-only"; b.append(sr); }
  sr.textContent = n ? `, ${t("groups_unread_tab", { n })}` : "";
}

let groupBusy = false;
async function groupTask(fn) {
  if (groupBusy) return;
  groupBusy = true;
  try {
    await ensureKey();
    return await fn();
  } catch (e) {
    toast(groupError(e));
    if (e?.message === "not_found" || e?.message === "not_member") {
      const id = S.sheet?.id;
      if (id) await forgetGroup(id);
      if (S.sheet?.type === "group") closeSheet();
    }
  } finally {
    groupBusy = false;
    renderGroups();
    renderSheet();
  }
}

// Your first group turns on "check my groups when the app opens" (once; it can be turned off in the Groups card).
function groupsAutoOnce() {
  if (getSetting("groupsAutoSet", false)) return;
  setSetting("groupsAuto", true);
  setSetting("groupsAutoSet", true);
}

// An invite link (opened, shared to AcroLog or pasted): join, or open the group if you are already in it.
function receiveInvite(inv) {
  goto("friends");
  if (!syncConfigured()) return toast(t("group_err"));
  if (S.groups.some((g) => g.id === inv.id)) return openGroup(inv.id);
  openSheet({ type: "group-join", id: inv.id, secret: inv.secret });
}

function openGroup(id) {
  if (!S.groupView.has(id)) refreshGroup(id); // sets groupBusy first, so the sheet opens on "Loading…"
  openSheet({ type: "group", id });
}

const refreshGroup = (id) => groupTask(async () => {
  await syncGroup(id);
  dropThreads(id); // board and comments load again
});

// Members and shared items of a group, from the server (call inside groupTask).
async function syncGroup(id) {
  const g = await getGroup(id, S.me.key);
  const items = await groupItems(id, S.me.key);
  const mine = S.groups.find((x) => x.id === id);
  if (!mine) return;
  rememberGroup(id, mine.secret, g);
  const now = S.groups.find((x) => x.id === id);
  if (now) { now.old = !(await inviteCurrent(now.secret, g.invite)); saveGroups(); }
  await keepGroupItems(id, items);
  await loadCrew(id);
  await loadCommunity();
  refresh();
}

// Saves what others shared in a group; your shares the server no longer has (removed by the organiser) stop showing
// as shared.
async function keepGroupItems(id, items) {
  await storeGroupItems(id, items.filter((f) => !f.mine));
  const live = new Set(items.filter((f) => f.mine).map((f) => f.id));
  for (const it of [...S.items.values()].filter((i) => gshareOf(i.id)[id] && !live.has(gshareOf(i.id)[id].cid))) await setGshare(it, id, null);
}

// Check groups when the app opens (roadmap §1c; setting "groupsAuto", turned on the first time you create or join a
// group, can be turned off in the Groups card). One request for the list of groups you are in: groups you were
// removed from or that were closed are forgotten (and you are told), names and member counts are updated. Then, for
// each group (at most 20), what is shared in it and its board, to count new messages. Read-only, at most once every
// 10 minutes; nothing is sent but your sync key. Any error (offline, older Worker) leaves everything as it was.
const GROUPS_TTL = 10 * 60e3;
let groupsCheckedAt = 0, groupsChecking = false;
async function checkGroups() {
  if (!getSetting("groupsAuto", false) || groupsChecking || groupBusy || !syncConfigured() || !S.me?.key || !S.groups.length
    || !navigator.onLine || Date.now() - groupsCheckedAt < GROUPS_TTL) return;
  groupsChecking = true;
  groupsCheckedAt = Date.now();
  try {
    const { groups, gone } = mergeMine(S.groups, await myGroups(S.me.key));
    for (const g of gone) await forgetGroup(g.id);
    if (gone.length) toast(t("groups_gone", { x: gone.map((g) => g.name).join(", ") }));
    S.groups = S.groups.map((g) => groups.find((x) => x.id === g.id) || g).filter((g) => groups.some((x) => x.id === g.id));
    saveGroups();
    const seen = getSetting("msgSeen", {}) || {};
    for (const g of S.groups.slice(0, 20)) {
      try {
        await keepGroupItems(g.id, await groupItems(g.id, S.me.key));
        const list = await listMessages(g.id, "", S.me.key);
        keepLast(g.id, list);
        const n = unreadCount(list, seen[threadKey(g.id, "")]);
        n ? S.unread.set(g.id, n) : S.unread.delete(g.id);
      } catch {} // this group only; the next one may still answer
    }
    await loadCommunity();
  } catch {} // offline or an older Worker: try again next time
  finally {
    groupsChecking = false;
    refresh();
    renderSheet();
  }
}

// Members who show their progress in this group. A Worker without migration 0005 answers with an error: then the
// section just says it could not load.
async function loadCrew(id) {
  crewAt.set(id, Date.now());
  try {
    const list = await crewProgress(id, S.me.key);
    S.crew.set(id, list);
    // The server is the truth about whether yours is shown (e.g. turned off from another phone with the same key).
    const on = list.some((c) => c.me);
    if (!!S.gprog[id] !== on) { on ? (S.gprog[id] = true) : delete S.gprog[id]; setSetting("gprog", S.gprog); }
  } catch {
    S.crew.delete(id);
  }
}

// Turn showing your progress to a group on or off.
const setGroupProgress = (id, on) => groupTask(async () => {
  try {
    if (on) await showProgress(id, groupSnapNow(), S.me.key);
    else await hideProgress(id, S.me.key);
  } catch (e) {
    // A Worker from before this feature answers 404 not_found (or 500 without migration 0005): that must not read as
    // "the group is gone" (groupTask would forget it), so say the server needs updating instead.
    if ((e?.status === 404 && e.message === "not_found") || e?.status === 500) {
      toast(t("gprog_not_ready", { x: `${e.status} ${e.message}` }));
      return;
    }
    throw e;
  }
  on ? (S.gprog[id] = true) : delete S.gprog[id];
  setSetting("gprog", S.gprog);
  await loadCrew(id);
  toast(t(on ? "gprog_shown" : "gprog_hidden"));
});

// Items shared in a group by others: kept with the community cache (store "community", id "gi-<id>", group: gid).
async function storeGroupItems(gid, list) {
  for (const c of await all("community")) if (c.group === gid) await remove("community", c.id);
  if (list.length) await put("community", list.map((f) => ({ ...toItem(f), id: "gi-" + f.id, community: false, group: gid })));
}

// Kept as a setting (not on the item), so built-in flows and figures can be shared without becoming edited copies.
const gshareOf = (id) => S.gshares[id] || {};
async function setGshare(it, gid, val) {
  const cur = { ...gshareOf(it.id) };
  if (val) cur[gid] = val;
  else delete cur[gid];
  if (Object.keys(cur).length) S.gshares[it.id] = cur;
  else delete S.gshares[it.id];
  setSetting("gshares", S.gshares);
  return it;
}

// Which flows and figures can be shared in a group: built-in or yours, not someone else's.
const groupShareable = (it) => ["flow", "fig"].includes(it?.kind) && !external(it) && !it.fromGroup;

const groupName = (gid) => S.groups.find((g) => g.id === gid)?.name || t("groups_title");

// Share one of your flows or figures only with the members of a group (or update it there).
async function shareItem(id, gid) {
  const it = S.items.get(id);
  const g = S.groups.find((x) => x.id === gid);
  if (!g || !groupShareable(it)) return;
  const flow = await sharePayload(it);
  if (!flow) return;
  return groupTask(async () => {
    const prev = gshareOf(id)[gid]?.cid || "";
    let res;
    try {
      res = await shareInGroup(gid, flow, S.me.key, prev);
    } catch (e) {
      if (!(prev && e?.status === 404)) throw e; // removed meanwhile: share it again as new
      res = await shareInGroup(gid, flow, S.me.key, "");
    }
    await setGshare(S.items.get(id), gid, { cid: res.id, at: new Date().toISOString() });
    toast(t(prev ? "gshare_updated" : "gshare_done", { g: g.name }));
    refresh();
  });
}

async function unshareItem(id, gid, ask = true) {
  const it = S.items.get(id);
  const sh = it && gshareOf(id)[gid];
  if (!sh) return true;
  if (ask && !confirm(t("gshare_stop_confirm", { x: nm(it), g: groupName(gid) }))) return false;
  try {
    await ensureKey();
    await unshareInGroup(gid, sh.cid, S.me.key);
  } catch (e) {
    if (![404, 403].includes(e?.status)) { toast(groupError(e)); return false; }
  }
  await setGshare(S.items.get(id), gid, null);
  if (ask) toast(t("gshare_stopped", { g: groupName(gid) }));
  refresh();
  renderSheet();
  return true;
}

// On one of your own flows or figures: where it is shared in your groups, and sharing it in another one.
function groupShareBox(it) {
  if (!groupShareable(it) || !syncConfigured()) return "";
  if (!S.groups.length) {
    return `<div class="sync-box"><h3>${esc(t("gshare_title"))}</h3><p class="hint">${esc(t("gshare_nogroups"))}</p>
      <button type="button" class="btn small" data-act="goto-groups">${esc(t("gshare_to_groups"))}</button></div>`;
  }
  const gs = gshareOf(it.id);
  const shared = S.groups.filter((g) => gs[g.id]);
  const rest = S.groups.filter((g) => !gs[g.id]);
  return `<div class="sync-box"><h3>${esc(t("gshare_title"))}</h3><p class="hint">${esc(t("gshare_hint"))}</p>
    ${shared.map((g) => { const sh = gs[g.id]; const stale = (it.updated || "") > (sh.at || "");
      return `<p class="hint"><b>${esc(t("gshare_in", { g: g.name, d: fmtDate(String(sh.at).slice(0, 10)) }))}</b></p>
      ${stale ? `<p class="alert warn">${esc(t("comm_stale"))}</p>` : ""}
      <div class="row">${stale ? `<button type="button" class="btn small primary" data-act="gshare" data-id="${esc(it.id)}" data-g="${esc(g.id)}" ${groupBusy ? "disabled" : ""}>${esc(t("gshare_update"))}</button>` : ""}
        <button type="button" class="btn small ghost" data-act="gshare-stop" data-id="${esc(it.id)}" data-g="${esc(g.id)}">${esc(t("gshare_stop"))}</button></div>
      ${commentsLink(g.id, sh.cid, shared.length > 1 ? t("comments_in", { g: g.name }) : "")}`; }).join("")}
    ${rest.length ? `<div class="inline"><select id="gshare-sel" aria-label="${esc(t("gshare_pick"))}">${rest.map((g) => opt(g.id, g.name, "")).join("")}</select>
      <button type="button" class="btn small" data-act="gshare" data-id="${esc(it.id)}" ${groupBusy ? "disabled" : ""}>${esc(t("gshare_btn"))}</button></div>` : ""}
  </div>`;
}

// On an item someone shared in one of your groups.
function groupItemBox(it) {
  const owner = S.groups.find((g) => g.id === it.group)?.role === "owner";
  return `<div class="sync-box"><p class="hint">${esc(t("gitem_by", { g: groupName(it.group), x: it.by || "?", d: fmtDate(new Date(it.updated).toISOString().slice(0, 10)) }))}</p>
    <p class="hint">${esc(t("gitem_private"))}</p>
    <p class="hint">${esc(t("comm_check_steps"))}</p>
    <div class="row"><button type="button" class="btn small" data-act="comm-copy" data-id="${esc(it.id)}">${esc(t(it.kind === "fig" ? "comm_copy_fig" : "comm_copy"))}</button>
    ${owner ? `<button type="button" class="btn small danger" data-act="gitem-remove" data-id="${esc(it.id)}">${esc(t("gitem_remove"))}</button>` : ""}</div>
    ${commentsLink(it.group, it.cid)}</div>`;
}

// Roadmap §5c: comments on a shared item live in Chats; its sheet shows how many there are (once Chats has loaded
// that group's threads) and opens them there.
function commentsLink(gid, target, title = "") {
  const seen = getSetting("msgSeen", {}) || {};
  const s = threadSummary(S.threads.get(gid), target, seen[threadKey(gid, target)]);
  const label = !s.known ? t("comments_go") : s.count ? t("comments_go_n", { n: s.count }) : t("comments_go_none");
  return `<h3>${esc(title || t("comments_title"))}</h3>
    <button type="button" class="btn small" data-act="chat" data-id="${esc(gid)}" data-t="${esc(target)}">${esc(label)}${s.unread ? ` <span class="badge new">${esc(t("group_unread", { n: s.unread }))}</span>` : ""}</button>`;
}

// ---------- group messages: the board (target "") and comments on shared items; gone after 30 days ----------
const threadKey = (gid, target) => `${gid}|${target}`;
const dropThreads = (gid) => { for (const k of [...S.msgs.keys()]) if (k.startsWith(gid + "|")) S.msgs.delete(k); };
const msgTime = (ms) => stampText(new Date(ms), S.lang);

function threadHtml(gid, target, owner, title = "") {
  const key = threadKey(gid, target);
  const th = S.msgs.get(key);
  if (!th) queueMicrotask(() => loadThread(gid, target));
  const board = !target;
  return `<div class="thread" data-thread="${esc(key)}">
    <h3>${esc(title || t(board ? "board_title" : "comments_title"))}</h3>
    <p class="hint">${esc(t(board ? "board_hint" : "comments_hint"))}</p>
    <div class="msgs-list" tabindex="-1" role="log" aria-label="${esc(title || t(board ? "board_title" : "comments_title"))}">${msgsListHtml(gid, target, owner)}</div>
    <div class="composer">
      <textarea rows="1" maxlength="${MSG.text}" data-thread-input="${esc(key)}" enterkeyhint="send" placeholder="${esc(t(board ? "msg_ph" : "comment_ph"))}" aria-label="${esc(t(board ? "msg_ph" : "comment_ph"))}">${esc(S.msgDraft[key] || "")}</textarea>
      <button type="button" class="send" data-act="msg-send" data-g="${esc(gid)}" data-t="${esc(target)}" aria-label="${esc(t("msg_send"))}" title="${esc(t("msg_send"))}">${SEND_ICO}</button>
    </div>
    <p class="composer-count hint" aria-live="polite">${esc(charsLeft(S.msgDraft[key] || ""))}</p>
  </div>`;
}

// Chat-style list: your messages on the right, others on the left with initials; a heading per day, and name and
// initials only on the first of several messages in a row from the same person.
const msgClock = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
function msgDay(ms) {
  const d = new Date(ms), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(d)) / 864e5);
  if (diff === 0) return t("day_today");
  if (diff === 1) return t("day_yesterday");
  return dayText(d, S.lang, { year: d.getFullYear() !== new Date().getFullYear() });
}

function msgsListHtml(gid, target, owner) {
  const th = S.msgs.get(threadKey(gid, target));
  if (!th || (th.loading && !th.list)) return `<p class="hint">${esc(t("group_loading"))}</p>`;
  if (th.err && !th.list) return `<p class="alert err">${esc(th.err)}</p>`;
  if (!th.list.length) return `<p class="hint chat-empty">${esc(t(target ? "comments_none" : "msg_none"))}</p>`;
  let html = th.more ? `<li class="chat-older"><button type="button" class="btn small ghost" data-act="msg-older" data-g="${esc(gid)}" data-t="${esc(target)}" ${th.older ? "disabled aria-busy=\"true\"" : ""}>${esc(t(th.older ? "group_loading" : "msg_older"))}</button></li>` : "";
  let lastDay = "", lastWho = null, unreadDone = !th.seenAt;
  for (const m of th.list) {
    if (!unreadDone && !m.mine && m.created > th.seenAt) {
      html += `<li class="chat-new" role="separator"><span>${esc(t("msg_new"))}</span></li>`;
      unreadDone = true;
      lastWho = null;
    }
    const day = msgDay(m.created);
    if (day !== lastDay) { html += `<li class="chat-day" role="separator"><span>${esc(day)}</span></li>`; lastDay = day; lastWho = null; }
    const who = m.mine ? "\u0000me" : m.name;
    const first = who !== lastWho;
    lastWho = who;
    const name = m.mine ? t("group_you") : m.name;
    const del = m.mine || owner ? `<button type="button" class="msg-del" data-act="msg-del" data-g="${esc(gid)}" data-t="${esc(target)}" data-m="${esc(m.id)}" aria-label="${esc(t("msg_del"))}" title="${esc(t("msg_del"))}">×</button>` : "";
    html += `<li class="msg ${m.mine ? "mine" : "theirs"}${first ? " first" : ""}">
      ${m.mine ? "" : `<span class="msg-av" aria-hidden="true">${first ? esc(initials(m.name)) : ""}</span>`}
      <div class="bubble">
        ${first && !m.mine ? `<b class="msg-name">${esc(name)}</b>` : `<span class="sr-only">${esc(name)}: </span>`}
        ${msgBody(m, gid)}
        <span class="msg-meta"><time datetime="${esc(new Date(m.created).toISOString())}" title="${esc(msgTime(m.created))}">${esc(msgClock(m.created))}</time>${del}</span>
      </div></li>`;
  }
  return `<ul class="chat">${html}</ul>`;
}

// Roadmap §4: a flow or figure posted on a board shows as a card (name, kind, level, picture) that opens its sheet.
// Only the ref inside the message is used, to find the item on this phone; the link itself is never rendered.
function msgBody(m, gid) {
  const c = parseCard(m.text);
  if (!c) return `<p class="msg-text">${esc(m.text)}</p>`;
  const it = refItem(c.ref, gid);
  if (!it) return `<div class="msg-card off"><b>${esc(c.label)}</b><span class="msg-card-sub">${esc(t(CID_RE.test(c.ref) ? "card_missing_shared" : "card_missing"))}</span></div>`;
  const thumb = thumbOf(it.id);
  return `<button type="button" class="msg-card" data-act="open" data-id="${esc(it.id)}">
    ${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="gen" style="--h:${hueOf(it)}" aria-hidden="true">${GLYPH[it.kind] || ""}</span>`}
    <span class="msg-card-txt"><b>${esc(nm(it))}</b><span class="msg-card-sub">${esc(it.kind === "fig" ? t("cat_" + it.cat) : t("ft_" + it.type))} ${dots(it.level)}</span></span>
  </button>`;
}

// The item a card's ref points to on this phone: a built-in one (same id everywhere), or by server id: an item shared
// in that group (by someone else, or your own copy), or a community one. gid null: any of your groups.
function refItem(ref, gid = null) {
  if (!CID_RE.test(ref)) return SEED_BY_ID.has(ref) ? S.items.get(ref) || null : null;
  const vals = [...S.items.values()];
  const inG = (x) => (gid ? x === gid : !!x);
  return vals.find((i) => i.group && inG(i.group) && i.cid === ref)
    || vals.find((i) => !external(i) && (i.pub === ref || Object.entries(gshareOf(i.id)).some(([g, sh]) => inG(g) && sh?.cid === ref)))
    || vals.find((i) => i.community && i.cid === ref) || null;
}

// What other members of a group can look up for this item: "" when they can't (your own item not shared there).
function chatRefOf(it, gid) {
  if (!["flow", "fig"].includes(it?.kind)) return "";
  if (it.group) return it.group === gid ? it.cid : "";
  if (it.community) return it.cid || "";
  if (SEED_BY_ID.has(it.id)) return it.id;
  return gshareOf(it.id)[gid]?.cid || it.pub || "";
}

// In a flow or figure sheet: post it as a card on the board of one of your groups.
function chatCardBox(it) {
  if (!syncConfigured() || !S.groups.length) return "";
  const gs = S.groups.filter((g) => chatRefOf(it, g.id));
  if (!gs.length) return "";
  return `<div class="sync-box"><h3>${esc(t("card_title"))}</h3><p class="hint">${esc(t("card_hint"))}</p>
    <div class="inline">${gs.length > 1 ? `<select id="card-sel" aria-label="${esc(t("card_pick"))}">${gs.map((g) => opt(g.id, g.name, "")).join("")}</select>` : ""}
    <button type="button" class="btn small" data-act="msg-card" data-id="${esc(it.id)}" data-g="${esc(gs[0].id)}" ${cardBusy ? "disabled" : ""}>${esc(gs.length > 1 ? t("card_send") : t("card_send_to", { g: gs[0].name }))}</button></div></div>`;
}

let cardBusy = false;
async function sendCard(id, gid) {
  const it = S.items.get(id), g = S.groups.find((x) => x.id === gid);
  const ref = chatRefOf(it, gid);
  if (!ref || !g || cardBusy) return;
  cardBusy = true;
  renderSheet();
  try {
    await ensureKey();
    await postMessage(gid, "", cardText(nm(it), `${location.origin}${location.pathname}`, ref), S.me.key);
    S.msgs.delete(threadKey(gid, ""));
    toast(t("card_sent", { g: g.name }));
  } catch (e) {
    toast(groupError(e));
  } finally {
    cardBusy = false;
    renderSheet();
  }
}

// A card's link opened in a browser (<app>#see=<ref>): the item's sheet, when this phone has it.
function openSee(ref) {
  const it = refItem(ref);
  goto("library");
  if (it) openSheet({ type: "item", id: it.id });
  else toast(t(CID_RE.test(ref) ? "card_missing_shared" : "card_missing"));
}

const SEND_ICO = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12 20 4l-4 16-4-6-8-2Z"/><path d="m12 14 8-10"/></svg>`;
// Shown only in the last 100 characters before the limit.
const charsLeft = (v) => { const n = MSG.text - String(v).length; return n <= 100 ? t("msg_left", { n }) : ""; };
// The message box grows with its text (up to about 6 lines), like a messaging app.
function fitComposer(el) {
  el.style.height = "auto";
  el.style.height = Math.min(el.scrollHeight + 2, 150) + "px";
  const c = el.closest(".thread")?.querySelector(".composer-count");
  if (c) c.textContent = charsLeft(el.value);
}
// Enter sends on a computer (Shift+Enter for a new line); on a phone Enter adds a line and the button sends.
const enterSends = () => matchMedia("(hover: hover) and (pointer: fine)").matches;

// Keeps the newest message in view, like a messaging app.
function scrollThreads() {
  requestAnimationFrame(() => {
    for (const el of $$(".msgs-list")) {
      const nu = el.querySelector(".chat-new");
      el.scrollTop = nu ? nu.offsetTop - el.offsetTop - 8 : el.scrollHeight;
    }
    for (const el of $$("[data-thread-input]")) if (el.value) fitComposer(el);
  });
}

// Only the list is redrawn, so what you are typing stays put. `keep`: stay where you are (older messages were added
// above, or one was deleted) instead of jumping to the newest.
function paintThread(gid, target, keep = false) {
  const key = threadKey(gid, target);
  const owner = S.groups.find((g) => g.id === gid)?.role === "owner";
  for (const el of $$("[data-thread]")) {
    if (el.dataset.thread !== key) continue;
    const list = el.querySelector(".msgs-list"), fromEnd = list.scrollHeight - list.scrollTop;
    list.innerHTML = msgsListHtml(gid, target, owner);
    if (keep) list.scrollTop = list.scrollHeight - fromEnd;
  }
  if (!keep) scrollThreads();
}

// Newest message time per thread, kept on this device only (setting "msgSeen"), for the "New messages" line.
function markSeen(key, list) {
  const newest = list.reduce((m, x) => Math.max(m, x.created), 0);
  if (!newest) return;
  const raw = getSetting("msgSeen", {}), seen = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  if ((Number(seen[key]) || 0) >= newest) return;
  const next = Object.fromEntries(Object.entries({ ...seen, [key]: newest }).sort((a, b) => b[1] - a[1]).slice(0, 200));
  setSetting("msgSeen", next);
}

async function loadThread(gid, target) {
  const key = threadKey(gid, target);
  const th = S.msgs.get(key) || {};
  if (th.loading) return;
  S.msgs.set(key, { ...th, loading: true });
  try {
    await ensureKey();
    const { list, more } = await messagesPage(gid, target, S.me.key);
    S.msgs.set(key, { list, more, seenAt: th.seenAt ?? (Number(getSetting("msgSeen", {})?.[key]) || 0) });
    markSeen(key, list);
    if (!target) {
      keepLast(gid, list);
      S.unread.delete(gid); // you have seen the board now
    } else keepThread(gid, target, list);
    renderGroups(); // its "Open your group chats" count
    renderChats();
  } catch (e) {
    S.msgs.set(key, { ...th, loading: false, err: groupError(e) });
  }
  paintThread(gid, target);
}

// "Show older messages": the page before the oldest one shown, added above it (at most 1,000 kept while open).
async function loadOlder(gid, target) {
  const key = threadKey(gid, target);
  const th = S.msgs.get(key);
  if (!th?.list?.length || th.older) return;
  S.msgs.set(key, { ...th, older: true });
  paintThread(gid, target, true);
  try {
    await ensureKey();
    const page = await messagesPage(gid, target, S.me.key, th.list[0]);
    const list = mergeOlder(th.list, page.list);
    S.msgs.set(key, { ...th, list, more: page.more && list.length < 1000, older: false });
  } catch (e) {
    S.msgs.set(key, { ...th, older: false });
    toast(groupError(e));
  }
  paintThread(gid, target, true);
  // Keyboard and screen-reader users stay in the conversation: on the button if more remain, else on the list.
  const el = $$("[data-thread]").find((x) => x.dataset.thread === key);
  (el?.querySelector('[data-act="msg-older"]') || el?.querySelector(".msgs-list"))?.focus({ preventScroll: true });
}

async function sendMessage(gid, target) {
  const key = threadKey(gid, target);
  const box = $$("[data-thread-input]").find((el) => el.dataset.threadInput === key);
  const text = cleanMsgText(box?.value);
  if (!text) return toast(t("msg_empty"));
  try {
    await ensureKey();
    await postMessage(gid, target, text, S.me.key);
  } catch (e) {
    return toast(groupError(e));
  }
  delete S.msgDraft[key];
  if (box) { box.value = ""; fitComposer(box); box.focus(); }
  S.msgs.delete(key);
  await loadThread(gid, target);
}

// ---------- Chats tab (roadmap §5, step 1): each group's board as a conversation ----------
// Newest board message per group, from loading a board, checking groups on open, or opening this tab.
// null = loaded and empty; missing = not loaded yet.
function keepLast(gid, list) {
  const m = Array.isArray(list) && list.length ? list[list.length - 1] : null;
  const cur = S.lastMsg.get(gid);
  if (!m) S.lastMsg.set(gid, null);
  else if (!cur || m.created >= cur.created) S.lastMsg.set(gid, m);
}

// A comment thread you just loaded (newest 100): its row in Chats shows that thread's newest comment now; gone
// when it has none left.
function keepThread(gid, target, list) {
  const rest = (S.threads.get(gid) || []).filter((th) => th.target !== target);
  if (list.length) {
    const old = (S.threads.get(gid) || []).find((th) => th.target === target);
    const others = list.filter((m) => !m.mine).map((m) => m.created).reverse().slice(0, THREADS.others);
    rest.push({ target, last: list[list.length - 1], others, count: Math.max(list.length, old?.count || 0) });
  }
  S.threads.set(gid, rest.sort((a, b) => b.last.created - a.last.created));
}

// Opening the tab loads each group's board (at most 20 groups, once a minute); read-only, like checking on open.
const CHATS_TTL = 60e3;
let chatsAt = 0, chatsBusy = false, chatsErr = false;
async function loadChats(force = false) {
  if (chatsBusy || !syncConfigured() || !S.groups.length || !navigator.onLine || (!force && Date.now() - chatsAt < CHATS_TTL)) return;
  chatsBusy = true;
  chatsErr = false;
  chatsAt = Date.now();
  renderChats();
  try {
    await ensureKey();
    const seen = getSetting("msgSeen", {}) || {};
    const some = S.groups.slice(0, 20);
    let fails = 0;
    for (const g of some) {
      try {
        const list = await listMessages(g.id, "", S.me.key);
        keepLast(g.id, list);
        const n = unreadCount(list, seen[threadKey(g.id, "")]);
        n ? S.unread.set(g.id, n) : S.unread.delete(g.id);
      } catch { fails++; continue; } // this group only (removed from it: checking groups on open drops it)
      try { S.threads.set(g.id, await listThreads(g.id, S.me.key)); } catch {} // an older Worker has no threads route
    }
    chatsErr = fails > 0 && fails === some.length;
  } catch { chatsErr = true; }
  finally {
    chatsBusy = false;
    renderGroups();
    renderChats();
  }
}

// When a message was written: the time today, "Yesterday", or the day.
const chatWhen = (ms) => { const d = msgDay(ms); return d === t("day_today") ? msgClock(ms) : d; };

function renderChats() {
  const box = $("#chats");
  if (!box) return;
  paintUnreadTab();
  const status = $("#chats-status");
  if (!syncConfigured()) {
    status.textContent = "";
    box.innerHTML = `<p class="alert warn">${esc(t("chats_unavailable"))}</p>`;
    return;
  }
  if (!S.groups.length) {
    status.textContent = "";
    box.innerHTML = `<div class="empty"><p>${esc(t("chats_none"))}</p>
      <button type="button" class="btn primary" data-act="goto-groups">${esc(t("gshare_to_groups"))}</button></div>`;
    return;
  }
  status.textContent = chatsBusy ? t("group_loading") : chatsErr ? t("chats_err") : "";
  const seen = getSetting("msgSeen", {}) || {};
  const lineOf = (m) => { const pv = chatPreview(m.text); return `${m.mine ? t("chat_you") : m.name}: ${pv.card ? t("chat_card", { x: pv.text }) : pv.text}`; };
  const badge = (n) => n ? `<span class="badge new"><span aria-hidden="true">${esc(numText(n, S.lang))}</span><span class="sr-only">${esc(t("group_unread", { n }))}</span></span>` : "";
  const when = (m) => m ? `<time datetime="${esc(new Date(m.created).toISOString())}">${esc(chatWhen(m.created))}</time>` : "";
  box.innerHTML = `<ul class="chats">${chatEntries(S.groups, S.lastMsg, S.threads).map((r) => {
    const g = r.group;
    if (r.kind === "item") {
      const th = r.thread, it = refItem(th.target, g.id), n = threadUnread(th, seen[threadKey(g.id, th.target)]);
      return `<li><button type="button" class="chat-row thread-row${n ? " has-new" : ""}" data-act="chat" data-id="${esc(g.id)}" data-t="${esc(th.target)}">
      <span class="msg-av gen" style="--h:${it ? hueOf(it) : 200}" aria-hidden="true">${it ? GLYPH[it.kind] || "" : "?"}</span>
      <span class="chat-row-txt"><span class="chat-row-top"><b>${esc(it ? nm(it) : t("chat_item_unknown"))}</b>${when(th.last)}</span>
        <span class="chat-row-in">${esc(t("chat_item_in", { g: g.name }))}</span>
        <span class="chat-row-sub"><span class="chat-row-last">${esc(lineOf(th.last))}</span>${badge(n)}</span></span>
    </button></li>`;
    }
    const m = S.lastMsg.get(g.id), n = S.unread.get(g.id) || 0;
    const line = m === undefined ? t(chatsBusy ? "group_loading" : "chat_not_loaded") : !m ? t("msg_none") : lineOf(m);
    return `<li><button type="button" class="chat-row${n ? " has-new" : ""}" data-act="chat" data-id="${esc(g.id)}">
      <span class="msg-av" aria-hidden="true">${esc(initials(g.name))}</span>
      <span class="chat-row-txt"><span class="chat-row-top"><b>${esc(g.name)}</b>${when(m)}</span>
        <span class="chat-row-sub"><span class="chat-row-last">${esc(line)}</span>${badge(n)}</span></span>
    </button></li>`;
  }).join("")}</ul>`;
}

// A group's board on its own, as a chat; the group's details (members, invite, shared items) one tap away.
// With a target (§5b): the comments on that shared item, with a button to open the item itself.
function chatSheet(id, target = "") {
  const local = S.groups.find((g) => g.id === id);
  if (!local) return "";
  if (target) {
    const it = refItem(target, id);
    return sheetTop(it ? nm(it) : t("chat_item_unknown")) + `
    <div class="list-head"><span class="hint">${esc(t("chat_item_in", { g: local.name }))}</span>
      <span class="row">${it ? `<button type="button" class="btn small ghost" data-act="open" data-id="${esc(it.id)}">${esc(t("chat_item_open"))}</button>` : ""}
      <button type="button" class="btn small ghost" data-act="group" data-id="${esc(id)}">${esc(t("chat_details"))}</button></span></div>
    ${threadHtml(id, target, local.role === "owner")}`;
  }
  return sheetTop(local.name) + `
    <div class="list-head"><span class="hint">${esc(t("group_members", { n: S.groupView.get(id)?.members?.length || local.count }))}</span>
      <button type="button" class="btn small ghost" data-act="group" data-id="${esc(id)}">${esc(t("chat_details"))}</button></div>
    ${threadHtml(id, "", local.role === "owner")}`;
}

function groupSheet(id) {
  const local = S.groups.find((g) => g.id === id);
  if (!local) return "";
  const g = S.groupView.get(id);
  const owner = local.role === "owner";
  const members = g ? `<h3>${esc(t("group_members", { n: g.members.length }))}</h3>
    <ul class="members">${g.members.map((m) => `<li${owner && !m.me ? ` class="member-row"` : ""}><span><b>${esc(m.name)}</b>${m.me ? ` <span class="hint">(${esc(t("group_you"))})</span>` : ""}${m.role === "owner" ? ` <span class="badge">${esc(t("group_owner"))}</span>` : ""}</span>${owner && !m.me
      ? `<button type="button" class="btn small ghost" data-act="group-remove" data-id="${esc(id)}" data-h="${esc(m.handle)}" aria-label="${esc(t("group_remove_label", { x: m.name }))}" ${groupBusy ? "disabled" : ""}>${esc(t("group_remove"))}</button>` : ""}</li>`).join("")}</ul>`
    : `<p class="hint" aria-live="polite">${esc(t(groupBusy ? "group_loading" : "group_err"))}</p>`;
  return sheetTop(local.name) + `
    ${owner ? `<p class="hint">${esc(t("group_by_you"))}</p>` : ""}
    <h3>${esc(t("group_invite_title"))}</h3>
    ${local.old && !owner ? `<p class="hint">${esc(t("group_invite_old"))}</p>` : `<p class="hint">${esc(t("group_invite_hint"))}</p>
    <div class="row"><button type="button" class="btn primary" data-act="group-share" data-id="${esc(id)}">${esc(t("group_share"))}</button>
      <button type="button" class="btn ghost" data-act="group-copy" data-id="${esc(id)}">${esc(t("copy_link"))}</button></div>`}
    ${owner ? `<div class="row"><button type="button" class="btn small" data-act="group-invite-new" data-id="${esc(id)}" ${groupBusy ? "disabled" : ""}>${esc(t("group_invite_new"))}</button></div>
    <p class="hint">${esc(t("group_invite_new_hint"))}</p>` : ""}
    ${members}
    ${g ? crewHtml(id) : ""}
    ${g ? groupItemsHtml(id) : ""}
    ${g ? `<h3>${esc(t("board_title"))}</h3>
    <button type="button" class="btn wide" data-act="chat" data-id="${esc(id)}">${esc(t("chat_open"))}${S.unread.get(id) ? ` <span class="badge new">${esc(t("group_unread", { n: S.unread.get(id) }))}</span>` : ""}</button>` : ""}
    <div class="row mt"><button type="button" class="btn small" data-act="group-refresh" data-id="${esc(id)}" ${groupBusy ? "disabled aria-busy=\"true\"" : ""}>${esc(t("group_refresh"))}</button>
      <button type="button" class="btn small danger" data-act="group-leave" data-id="${esc(id)}">${esc(t(owner ? "group_close" : "group_leave"))}</button></div>
    <p class="hint">${esc(t(owner ? "group_close_hint" : "group_leave_hint"))}</p>`;
}

// Crew progress: your switch, then each member who shows theirs, with what you could train together.
function crewHtml(gid) {
  const crew = S.crew.get(gid);
  const on = !!S.gprog[gid];
  const how = (x) => ` <small>${esc(t(x.how))}</small>`;
  const others = (crew || []).filter((c) => !c.me);
  const row = (c) => {
    const pair = compare(S.progress, c.snap, S.roles).pair.slice(0, 6);
    return `<li><b>${esc(c.name)}</b> <span class="hint">${esc(t("gprog_line", { s: solidCount(c.snap), d: fmtDate(c.snap.at.slice(0, 10)) }))}</span>
      ${pair.length ? `<p class="hint">${esc(t("pair_title"))}</p>${idChips(pair, c.snap, how)}` : ""}</li>`;
  };
  return `<h3>${esc(t("gprog_title"))}</h3>
    <label class="check"><input type="checkbox" id="gprog-on" data-id="${esc(gid)}" ${on ? "checked" : ""} ${groupBusy ? "disabled" : ""}><span>${esc(t("gprog_on"))}</span></label>
    <p class="hint">${esc(t("gprog_hint"))}</p>
    ${!crew ? `<p class="hint">${esc(t("gprog_err"))}</p>`
      : others.length ? `<ul class="members">${others.map(row).join("")}</ul>`
      : `<p class="hint">${esc(t(on ? "gprog_none_yet" : "gprog_none"))}</p>`}`;
}

function groupItemsHtml(gid) {
  const theirs = sortItems([...S.items.values()].filter((i) => i.group === gid));
  const mine = sortItems([...S.items.values()].filter((i) => gshareOf(i.id)[gid]));
  const row = (it, you) => `<li><button type="button" class="link" data-act="open" data-id="${esc(it.id)}">${esc(nm(it))}</button>
    <span class="hint">${esc(t(it.kind === "fig" ? "tab_figures" : "tab_flows"))} · ${esc(you ? t("group_you") : it.by || "?")}</span></li>`;
  return `<h3>${esc(t("group_items_title"))}</h3>
    ${theirs.length + mine.length ? `<ul class="members">${[...theirs.map((it) => row(it, false)), ...mine.map((it) => row(it, true))].join("")}</ul>`
      : `<p class="hint">${esc(t("group_items_none"))}</p>`}`;
}

const groupNewSheet = () => sheetTop(t("group_new_title")) + `
  <label><span>${esc(t("group_name"))}</span><input id="group-name" maxlength="${GLIMITS.name}" autocomplete="off" placeholder="${esc(t("group_name_ph"))}"></label>
  <p class="hint">${esc(t("group_new_hint"))}</p>
  <button type="button" class="btn primary wide" data-act="group-create" ${groupBusy ? "disabled aria-busy=\"true\"" : ""}>${esc(t("group_create"))}</button>`;

const groupJoinSheet = () => sheetTop(t("group_join_title")) + `
  <p class="hint">${esc(t("group_join_text"))}</p>
  <label><span>${esc(t("group_your_name"))}</span><input id="group-member" maxlength="${GLIMITS.member}" autocomplete="nickname" value="${esc(S.me?.name || getSetting("groupMember", ""))}"></label>
  <button type="button" class="btn primary wide" data-act="group-join" ${groupBusy ? "disabled aria-busy=\"true\"" : ""}>${esc(t("group_join_btn"))}</button>`;

async function shareGroup(id, copyOnly) {
  const g = S.groups.find((x) => x.id === id);
  if (!g) return;
  const url = groupLink(g);
  try {
    if (!copyOnly && navigator.share) {
      await navigator.share({ title: "AcroLog", text: t("group_share_text", { x: g.name }), url });
    } else {
      await navigator.clipboard.writeText(url);
      toast(t("link_copied"));
    }
  } catch (e) {
    if (e?.name === "AbortError") return;
    openSheet({ type: "link", url });
  }
}

// Chips for a list of ids; entries you don't have yet (a friend's library pick) can be added with one tap.
function idChips(list, fr, extra = () => "") {
  return `<div class="row">${list.map((x) => {
    const id = x.id || x[0];
    const dot = S.items.has(id) ? `<span class="dot s${st(id)}"></span>` : "";
    const act = S.items.has(id) ? `data-act="open" data-id="${esc(id)}"` : id.startsWith("ap-") ? `data-act="lib-track" data-ap="${esc(id.slice(3))}"` : "disabled";
    return `<button type="button" class="chip" ${act}>${dot}${S.items.has(id) || !id.startsWith("ap-") ? "" : "＋ "}${esc(idName(id, fr))}${extra(x)}</button>`;
  }).join("")}</div>`;
}

function togetherHtml(name, fr) {
  const tg = together(S.sessions, name);
  if (!tg.sessions.length) return `<p class="hint">${esc(t("together_none", { x: name }))}</p>`;
  return `<p>${esc(t("together_line", { s: t(tg.sessions.length === 1 ? "n_session" : "n_sessions", { n: tg.sessions.length }), h: numText(tg.minutes / 60, S.lang, 1), d: fmtDate(tg.last) }))}</p>
    ${tg.top.length ? `<p class="hint">${esc(t("together_top"))}</p>${idChips(tg.top, fr, (x) => ` <small>×${x[1]}</small>`)}` : ""}
    <div class="row mt">${tg.sessions.slice(0, 8).map((s) => `<span class="tag">${esc(fmtDate(s.date))}</span>`).join("")}</div>`;
}

function friendSheet(fr) {
  const cmp = compare(S.progress, fr, S.roles);
  const how = (x) => ` <small>${esc(t(x.how))}</small>`;
  return sheetTop(fr.name) + `
    ${fr.note ? `<p class="desc">${esc(fr.note)}</p>` : ""}
    <p class="${daysAgo(fr.at) > 30 ? "alert warn" : "hint"}">${esc(t("as_of_long", { d: fmtDate(fr.at.slice(0, 10), true), n: daysAgo(fr.at) }))}</p>
    ${friendKpis(fr)}
    <label class="mt"><span>${esc(t("alias"))}</span><input id="friend-alias" data-id="${esc(fr.id)}" value="${esc(fr.alias || fr.name)}" maxlength="40"></label>
    <p class="hint">${esc(t("alias_hint"))}</p>
    <h3>${esc(t("together_title"))}</h3>${togetherHtml(fr.alias || fr.name, fr)}
    <h3>${esc(t("pair_title"))}</h3>${cmp.pair.length ? idChips(cmp.pair, fr, how) : `<p class="hint">${esc(t("pair_none"))}</p>`}
    <h3>${esc(t("learn_title", { x: fr.name }))}</h3>${cmp.learn.length ? idChips(cmp.learn, fr) : `<p class="hint">${esc(t("cmp_none"))}</p>`}
    <h3>${esc(t("teach_title", { x: fr.name }))}</h3>${cmp.teach.length ? idChips(cmp.teach, fr) : `<p class="hint">${esc(t("cmp_none"))}</p>`}
    ${fr.rc?.length ? `<h3>${esc(t("their_sessions"))}</h3>${fr.rc.map(([d, m, ids]) => `<div class="card session"><b>${esc(fmtDate(d))}</b>
      <span class="hint">${m ? esc(m + " min") : ""}</span>${ids.length ? idChips(ids.map((id) => [id]), fr) : ""}</div>`).join("")}` : ""}
    <div class="row mt"><button type="button" class="btn primary" data-act="share-me">${esc(t("send_mine"))}</button></div>
    <p class="hint">${esc(t("update_how", { x: fr.name }))}</p>
    <div class="row end"><button type="button" class="btn danger small" data-act="friend-del" data-id="${esc(fr.id)}">${esc(t("delete"))}</button></div>`;
}

function partnerSheet(name) {
  return sheetTop(name) + `<h3>${esc(t("together_title"))}</h3>${togetherHtml(name, null)}
    <p class="alert warn mt">${esc(t("partner_invite", { x: name }))}</p>
    <button type="button" class="btn primary wide" data-act="share-me">${esc(t("send_mine"))}</button>`;
}

function incomingSheet(snap) {
  const match = [...new Set(S.sessions.flatMap((s) => s.partners || []))].find((p) => sameName(p, snap.name));
  return sheetTop(t("incoming_title", { x: snap.name })) + `
    ${snap.note ? `<p class="desc">${esc(snap.note)}</p>` : ""}
    <p class="hint">${esc(t("as_of_long", { d: fmtDate(snap.at.slice(0, 10), true), n: daysAgo(snap.at) }))}</p>
    ${friendKpis(snap)}
    <label><span>${esc(t("alias"))}</span><input id="incoming-alias" value="${esc(match || snap.name)}" maxlength="40"></label>
    <p class="hint">${esc(t("incoming_hint"))}</p>
    <button type="button" class="btn primary wide" data-act="friend-add">${esc(t("friend_add"))}</button>`;
}

// Video: tap-to-load player (nothing is fetched from YouTube/Instagram until Play), plus source links.
function videoHtml(it) {
  const v = videoInfo(it.video);
  const links = [];
  if (it.video) links.push(link(v?.url || it.video, t("watch_on", { x: platformName(it.video) })));
  if (it.ap) links.push(link(ACROPEDIA_BASE + encodeURIComponent(it.ap) + "/", t("acropedia_page")));
  if (it.guide) links.push(link(GUIDE_BASE + it.guide, t("tutorial")));
  if (Array.isArray(it.ext) && /^https:\/\//.test(it.ext[0])) links.push(link(it.ext[0], t("tutorial_ext", { x: it.ext[1] || platformName(it.ext[0]) })));
  if (!links.length) return "";
  return `<div class="video-box">
    ${v ? `<button type="button" class="player" data-act="play" data-id="${esc(it.id)}">${PLAY}<span>${esc(t("play_video"))}</span>
      <small>${esc(t("play_hint", { x: platformName(it.video) }))}</small></button>` : ""}
    <p class="links">${links.join(" · ")}</p>
    ${it.ap ? `<p class="hint">${esc(t("video_credit"))}</p>` : ""}
  </div>`;
}

// The flow editor's step picker (roadmap §9b): the figures your other flows go to from the last step come first
// (*After Star*), then all figures. A step no other flow reaches from the one before gets a note, never a block.
const stepGraph = () => flows().map((fl) => ({ id: fl.id, steps: stepsOf(fl) }));

function stepOptions(e) {
  const last = e.steps[e.steps.length - 1];
  const { next, rest } = stepChoices(last, stepGraph(), sortItems(figs()).map((i) => i.id), e.id);
  if (!next.length) return itemOptions("", ["fig"]);
  const opts = (ids) => ids.map((id) => opt(id, nm(S.items.get(id)), "")).join("");
  return `<optgroup data-next label="${esc(t("step_next", { x: nm(S.items.get(last)) }))}">${opts(next)}</optgroup>
    <optgroup label="${esc(t("step_rest"))}">${opts(rest)}</optgroup>`;
}

function editorSheet(e) {
  const flow = e.kind === "flow";
  const gaps = new Set(flow ? stepGaps(e.steps, stepGraph(), e.id) : []);
  return sheetTop(t(e.isNew ? (flow ? "new_flow" : "new_fig") : "edit")) + `
    <label><span>${esc(t("name"))}</span><input id="e-name" value="${esc(e.name ? nm(e) : "")}" autocomplete="off"></label>
    ${flow ? `<label><span>${esc(t("type"))}</span><select id="e-type">${FLOW_TYPES.map((x) => opt(x, t("ft_" + x), e.type)).join("")}</select></label>`
      : `<label><span>${esc(t("category"))}</span><select id="e-cat">${CATS.map((x) => opt(x, t("cat_" + x), e.cat)).join("")}</select></label>`}
    <label><span>${esc(t("level"))}</span><select id="e-level">${LEVELS.map((l) => opt(l, t.list("levels")[l], e.level)).join("")}</select></label>
    <label><span>${esc(t("hashtag"))}</span><input id="e-tag" value="${esc(e.tag || "")}" placeholder="acroyoga" autocomplete="off"></label>
    <label><span>${esc(t("video_link"))}</span><input id="e-video" type="url" inputmode="url" value="${esc(e.video || "")}" placeholder="https://youtu.be/…" autocomplete="off"></label>
    <label><span>${esc(t("description"))}</span><textarea id="e-desc" rows="2">${esc(txt(e.desc))}</textarea></label>
    ${flow ? `<fieldset><legend>${esc(t("steps"))}</legend>
      <ol class="edit-steps">${e.steps.map((id, i) => { const name = nm(S.items.get(id)); return `<li><span>${esc(name)}</span>
        <button type="button" class="x" data-act="step-move" data-i="${i}" data-d="-1" aria-label="${esc(t("step_up", { name }))}" ${i ? "" : "disabled"}>↑</button>
        <button type="button" class="x" data-act="step-move" data-i="${i}" data-d="1" aria-label="${esc(t("step_down", { name }))}" ${i < e.steps.length - 1 ? "" : "disabled"}>↓</button>
        <button type="button" class="x" data-act="step-del" data-i="${i}" aria-label="${esc(t("step_del", { name }))}">×</button>
        ${gaps.has(i) ? `<small class="hint step-gap">${esc(t("step_gap", { a: nm(S.items.get(e.steps[i - 1])), b: name }))}</small>` : ""}</li>`; }).join("")}</ol>
      <div class="inline"><select id="e-add" aria-label="${esc(t("pick_step"))}">${stepOptions(e)}</select>
        <button type="button" class="btn small" data-act="step-add">${esc(t("add"))}</button></div></fieldset>` : ""}
    <fieldset><legend>${esc(t("my_media"))}</legend>
      ${e.newPhoto ? `<img class="e-preview" src="${esc(e.newPhotoUrl)}" alt="">` : ""}
      ${e.newPhoto ? `<p class="hint">${esc(t("my_video_pending", { x: e.newPhoto.name || "…" }))}</p>` : ""}
      ${myVideo(e.id) ? `<p class="hint">${esc(t("my_video_have"))}</p>` : ""}
      ${myPhotos(e.id).length ? `<p class="hint">${esc(t("my_photos_have", { n: myPhotos(e.id).length }))}</p>` : ""}
      <label class="btn small ghost file"><span>＋ ${esc(t("my_media_add"))}</span>
        <input type="file" accept="image/*" data-change="e-media-file"></label>
      <p class="hint">${esc(t("my_media_hint"))}</p></fieldset>
    ${e.id.startsWith("u-") && syncConfigured() ? `<div class="sync-box">
      <label class="check"><input type="checkbox" id="e-share" ${e.share ?? !!e.pub ? "checked" : ""}><span>${esc(t(e.pub ? "e_share_update" : "e_share"))}</span></label>
      <p class="hint">${esc(t(flow ? "e_share_hint" : "e_share_hint_fig"))}</p></div>` : ""}
    ${groupShareable(e) && syncConfigured() ? `<fieldset class="sync-box"><legend>${esc(t("gshare_title"))}</legend>
      ${S.groups.length ? S.groups.map((g) => `<label class="check"><input type="checkbox" data-e-group="${esc(g.id)}" ${(e.groupsWant ? e.groupsWant.includes(g.id) : !!gshareOf(e.id)[g.id]) ? "checked" : ""}><span>${esc(t("e_gshare", { g: g.name }))}</span></label>`).join("")
        + `<p class="hint">${esc(t("gshare_hint"))}</p>` : `<p class="hint">${esc(t("gshare_nogroups"))}</p>`}</fieldset>` : ""}
    <p class="alert err" id="e-err" hidden></p>
    <button type="button" class="btn primary wide" data-act="save-item">${esc(t("save"))}</button>`;
}

function readEditor() {
  const e = S.sheet.item;
  const name = $("#e-name").value.trim();
  if (!(typeof e.name === "object" && name === nm(e))) e.name = name;
  if (e.kind === "flow") e.type = $("#e-type").value;
  else e.cat = $("#e-cat").value;
  e.level = Number($("#e-level").value);
  e.tag = $("#e-tag").value.trim().replace(/^#/, "");
  e.desc = $("#e-desc").value.trim();
  const v = $("#e-video").value.trim();
  e.video = v ? findUrl(v) || "" : "";
  if ($("#e-share")) e.share = $("#e-share").checked;
  if ($$("[data-e-group]").length) e.groupsWant = $$("[data-e-group]").filter((c) => c.checked).map((c) => c.dataset.eGroup);
  return e;
}

async function saveItem() {
  const e = readEditor();
  if (!nm(e).trim() || nm(e) === "?") {
    const err = $("#e-err");
    err.textContent = t("name_needed");
    err.hidden = false;
    return;
  }
  const rec = { id: e.id, kind: e.kind, name: e.name, level: e.level, tag: e.tag, desc: e.desc, updated: new Date().toISOString() };
  if (e.video) rec.video = e.video;
  if (e.ap) rec.ap = e.ap;
  if (e.guide) rec.guide = e.guide;
  if (e.ext) rec.ext = e.ext;
  if (e.safety) rec.safety = e.safety;
  if (e.pub) Object.assign(rec, { pub: e.pub, pubAt: e.pubAt });
  if (e.fromGroup) rec.fromGroup = e.fromGroup; // a copy from a group stays unshareable
  if (e.kind === "flow") Object.assign(rec, { type: e.type, steps: e.steps });
  else rec.cat = e.cat;
  await put("items", rec);
  S.items.set(rec.id, rec);
  if (e.fromRef) {
    // The shared link became this item's video: it leaves the inbox.
    await remove("refs", e.fromRef);
    S.refs = S.refs.filter((r) => r.id !== e.fromRef);
  }
  if (e.newPhoto) await savePhoto(rec.id, e.newPhoto);
  if (e.newPhotoUrl) URL.revokeObjectURL(e.newPhotoUrl);
  refresh();
  openSheet({ type: "item", id: rec.id });
  if (e.share) await publishItem(rec.id, { ask: false });
  // Groups ticked in the editor: share there (or update it), and stop sharing where it was unticked.
  if (e.groupsWant) {
    const was = gshareOf(rec.id);
    for (const gid of e.groupsWant) if (!was[gid] || (rec.updated || "") > (was[gid].at || "")) await shareItem(rec.id, gid);
    for (const gid of Object.keys(was)) if (!e.groupsWant.includes(gid)) await unshareItem(rec.id, gid, false);
    renderSheet();
  }
}

async function deleteVideos(target) {
  for (const v of S.videos.filter((x) => x.target === target)) {
    await remove("videos", v.id);
    URL.revokeObjectURL(v.url);
  }
  S.videos = S.videos.filter((x) => x.target !== target);
}

const newItem = (kind, extra = {}) => ({ id: "u-" + uid(), kind, isNew: true, name: "", level: 1, cat: "lbase", type: "flow", steps: [], tag: "", ...extra });

// Library → + New (roadmap §7b): figure, flow or figure from a photo. What the Library is filtered to comes first and
// is filled in (a flow type, a figure category); the person can still change it in the editor.
function newSheet() {
  const nf = newFor(S.libf);
  const pre = (x) => `<span class="hint">${esc(t("new_preset", { x }))}</span>`;
  const fig = `<button type="button" class="btn wide new-opt${nf.first === "fig" ? " primary" : ""}" data-act="new-fig">
      <strong>${esc(t("new_fig"))}</strong><span class="hint">${esc(t("new_fig_sub"))}</span>${nf.fig.cat ? pre(t("cat_" + nf.fig.cat)) : ""}</button>`;
  const flow = `<button type="button" class="btn wide new-opt${nf.first === "flow" ? " primary" : ""}" data-act="new-flow">
      <strong>${esc(t("new_flow"))}</strong><span class="hint">${esc(t("new_flow_sub"))}</span>${nf.flow.type ? pre(t("ft_" + nf.flow.type)) : ""}</button>`;
  const photo = `<label class="btn wide file new-opt"><strong>${esc(t("new_fig_media"))}</strong><span class="hint">${esc(t("new_media_hint"))}</span>
      <input type="file" accept="image/*" data-change="new-fig-media" aria-label="${esc(t("new_fig_media"))}"></label>`;
  return sheetTop(t("new_title")) + `<div class="new-pick">${nf.first === "flow" ? flow + fig : fig + flow}${photo}</div>`;
}

// ---------- first run ----------
function welcomeSheet() {
  const rv = S.roles.length === 2 ? "both" : S.roles[0];
  return sheetTop(t("ob_title")) + `
    <p>${esc(t("ob_intro"))}</p>
    <label><span>${esc(t("ob_lang"))}</span><select id="ob-lang">${langOpts(S.lang)}</select></label>
    <fieldset><legend>${esc(t("roles_title"))}</legend><div class="choices">
      ${[["both", "roles_both"], ["base", "role_base"], ["flyer", "role_flyer"]].map(([v, k]) =>
        `<label><input type="radio" name="ob-roles" value="${v}" ${rv === v ? "checked" : ""}><span>${esc(t(k))}</span></label>`).join("")}</div></fieldset>
    <h3>${esc(t("ob_how"))}</h3>
    <ol class="ob-steps">${t.list("ob_steps").map((x, i) => `<li><span class="n">${i + 1}</span><span>${esc(x)}</span></li>`).join("")}</ol>
    <div class="ob-legend">${STATUS.map((v) => pill(v)).join("")}</div>
    <p class="hint">${esc(t("ob_private"))}</p>
    <button type="button" class="btn primary wide" data-act="ob-done" data-v="library">${esc(t("cta_mark"))}</button>
    <button type="button" class="btn ghost wide mt" data-act="ob-done" data-v="log">${esc(t("cta_log"))}</button>`;
}

// ---------- log ----------
function renderLog() {
  const d = S.draft;
  if (!$("#s-date").value) $("#s-date").value = today();
  $("#s-items").innerHTML = d.items.length ? d.items.map((id) => `<span class="tag">${esc(nm(S.items.get(id)))}
    <button type="button" data-act="s-del" data-id="${esc(id)}" aria-label="${esc(t("delete"))}">×</button></span>`).join("")
    : `<span class="hint">${esc(t("nothing_yet"))}</span>`;
  $("#s-pick").innerHTML = itemOptions($("#s-pick").value);
  const quick = [...S.items.values()].filter((i) => [1, 2].includes(st(i.id)) && !d.items.includes(i.id))
    .sort((a, b) => (S.practice.get(b.id)?.last || "").localeCompare(S.practice.get(a.id)?.last || "")).slice(0, 10);
  $("#s-suggest").innerHTML = quick.map((i) => `<button type="button" class="chip" data-act="s-quick" data-id="${esc(i.id)}"><span class="dot s${st(i.id)}"></span>+ ${esc(nm(i))}</button>`).join("")
    || `<span class="hint">${esc(t("quick_none"))}</span>`;
  $("#s-mood").innerHTML = [1, 2, 3, 4, 5].map((v) => `<button type="button" data-act="mood" data-v="${v}" aria-pressed="${d.mood === v}">${esc(t.list("moods")[v])}</button>`).join("");
  $("#s-cancel").hidden = !d.editing;
  $("#s-repeat").hidden = !!d.editing || !S.sessions.length;
  const min = Number($("#s-min").value) || 0;
  $("#s-mins").innerHTML = [30, 60, 90, 120, 180].map((m) => `<button type="button" class="chip" data-act="s-min" data-v="${m}" aria-pressed="${min === m}">${m} min</button>`).join("");
  $("#s-title").textContent = t(d.editing ? "edit_session" : "new_session");
  const partners = [...new Set([...S.sessions.flatMap((s) => s.partners || []), ...S.friends.map((f) => f.alias || f.name)])].sort();
  $("#partners-dl").innerHTML = partners.map((p) => `<option value="${esc(p)}">`).join("");
  const q = fold(S.logQ.trim());
  const found = q ? S.sessions.filter((s) => hits(q, s.date, fmtDate(s.date, true), s.notes, ...(s.partners || []),
    ...(s.items || []).filter((id) => S.items.has(id)).map((id) => nm(S.items.get(id))))) : S.sessions;
  $("#log-q").hidden = !S.sessions.length;
  $("#log-count").textContent = q ? t("n_shown", { n: found.length }) : "";
  $("#sessions").innerHTML = found.slice(0, q ? 200 : 60).map(sessionCard).join("")
    || (q ? noMatch("log-clear")
      : `<div class="empty"><p>${esc(t("no_sessions_cta"))}</p><button type="button" class="btn" data-act="s-focus">${esc(t("cta_log"))}</button></div>`);
}

function sessionCard(s) {
  const items = (s.items || []).filter((id) => S.items.has(id));
  return `<article class="card session">
    <div class="sess-top"><b>${esc(fmtDate(s.date))}</b>
      <span class="hint">${[s.minutes ? s.minutes + " min" : "", s.mood ? t.list("moods")[s.mood] : ""].filter(Boolean).map(esc).join(" · ")}</span>
      <button type="button" class="btn small ghost" data-act="s-edit" data-id="${esc(s.id)}">${esc(t("edit"))}</button>
      <button type="button" class="x" data-act="s-remove" data-id="${esc(s.id)}" aria-label="${esc(t("delete"))}">×</button></div>
    ${s.partners?.length ? `<p class="hint">${esc(t("with"))} ${esc(s.partners.join(", "))}</p>` : ""}
    ${items.length ? `<div class="row">${items.map((id) => `<button type="button" class="chip" data-act="open" data-id="${esc(id)}"><span class="dot s${st(id)}"></span>${esc(nm(S.items.get(id)))}</button>`).join("")}</div>` : ""}
    ${s.notes ? `<p class="notes">${esc(s.notes)}</p>` : ""}
  </article>`;
}

function resetDraft() {
  S.draft = { items: [], mood: 0, editing: null };
  $("#session-form").reset();
  $("#s-date").value = today();
}

// Longest session the log accepts: a whole day.
const MAX_MIN = 1440;
async function saveSession(ev) {
  ev.preventDefault();
  const d = S.draft;
  const old = d.editing ? S.sessions.find((s) => s.id === d.editing) : null;
  const s = {
    id: old?.id || uid(),
    created: old?.created || new Date().toISOString(),
    date: $("#s-date").value || today(),
    minutes: Math.max(0, Math.round(Number($("#s-min").value) || 0)),
    partners: $("#s-partners").value.split(",").map((x) => x.trim()).filter(Boolean),
    items: [...d.items],
    mood: d.mood,
    notes: $("#s-notes").value.trim()
  };
  if (!s.items.length && !s.minutes && !s.notes) return toast(t("session_empty"));
  // A typo like 9000 for 90 would inflate total hours (and what friends see) for good: ask instead of saving.
  if (s.minutes > MAX_MIN) {
    $("#s-min").focus();
    return toast(t("minutes_max", { n: MAX_MIN }));
  }
  await put("sessions", s);
  markChanged();
  S.sessions = [s, ...S.sessions.filter((x) => x.id !== s.id)];
  sortData();
  resetDraft();
  refresh();
  toast(t("session_saved"));
}

function editSession(id) {
  const s = S.sessions.find((x) => x.id === id);
  if (!s) return;
  S.draft = { items: [...(s.items || [])], mood: s.mood || 0, editing: s.id };
  $("#s-date").value = s.date;
  $("#s-min").value = s.minutes || "";
  $("#s-partners").value = (s.partners || []).join(", ");
  $("#s-notes").value = s.notes || "";
  renderLog();
  $("#session-form").scrollIntoView({ block: "start" });
}

async function logToday(id) {
  const d = today();
  let s = S.sessions.find((x) => x.date === d);
  if (s) {
    if (!s.items.includes(id)) s.items.push(id);
  } else {
    s = { id: uid(), created: new Date().toISOString(), date: d, minutes: 0, partners: [], items: [id], mood: 0, notes: "" };
    S.sessions.unshift(s);
  }
  await put("sessions", s);
  markChanged();
  sortData();
  refresh();
  renderSheet();
  toast(t("logged_today"));
}

// ---------- progress ----------
function weeklyChart(weeks) {
  const W = 360, H = 130, pad = 18, bw = (W - 8) / weeks.length;
  const max = Math.max(1, ...weeks.map((w) => w.count));
  const bars = weeks.map((w, i) => {
    const h = Math.round((H - pad * 2) * (w.count / max));
    const x = 4 + i * bw + 3, y = H - pad - h;
    return `<rect x="${x}" y="${y}" width="${bw - 6}" height="${Math.max(h, 1)}" rx="3" class="${w.count ? "bar" : "bar0"}"><title>${esc(fmtDate(w.week))}: ${w.count}</title></rect>`
      + (w.count ? `<text x="${x + (bw - 6) / 2}" y="${y - 4}" text-anchor="middle">${w.count}</text>` : "");
  }).join("");
  // role="img" hides the bars from screen readers, so the label carries the numbers.
  const summary = t("weekly_summary", { n: weeks.length, total: weeks.reduce((a, w) => a + w.count, 0),
    max: Math.max(0, ...weeks.map((w) => w.count)), now: weeks[weeks.length - 1].count });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(summary)}">${bars}
    <text x="4" y="${H - 3}" class="axis">${esc(fmtDate(weeks[0].week))}</text>
    <text x="${W - 4}" y="${H - 3}" class="axis" text-anchor="end">${esc(t("this_week"))}</text></svg>`;
}

function distBar(counts) {
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  return `<div class="dist">${counts.map((c, v) => c ? `<span class="s${v}" style="flex:${c}" title="${esc(statusName(v))}: ${c}">${c}</span>` : "").join("")}</div>`;
}

function renderProgress() {
  const tot = totals(S.sessions);
  const F = figs(), FL = flows();
  const solid = F.filter((i) => st(i.id) >= 3).length;
  $("#kpis").innerHTML = [
    [tot.count, t("kpi_sessions")],
    [numText(tot.minutes / 60, S.lang, tot.minutes >= 600 ? 0 : 1), t("kpi_hours")],
    [streakWeeks(S.sessions), t("kpi_streak")],
    [`${solid}/${F.length}`, t("kpi_solid")]
  ].map(([v, l]) => `<div class="kpi"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join("");
  $("#weekly").innerHTML = weeklyChart(weekly(S.sessions, 12));
  const legend = `<div class="legend">${STATUS.map((v) => `<span><span class="dot s${v}"></span>${esc(statusName(v))}</span>`).join("")}</div>`;
  $("#dist").innerHTML = S.roles.map((r) => `<h3>${esc(t("role_" + r))}</h3>
    <p class="hint">${esc(t("tab_figures"))}</p>${distBar(statusCounts(F, S.progress, [r]))}
    <p class="hint">${esc(t("tab_flows"))}</p>${distBar(statusCounts(FL, S.progress, [r]))}`).join("") + legend;
  $("#levels").innerHTML = LEVELS.map((l) => {
    const xs = F.filter((i) => i.level === l);
    const done = xs.filter((i) => st(i.id) >= 3).length;
    const pct = xs.length ? Math.round((100 * done) / xs.length) : 0;
    return `<div class="lvl-row"><span>${esc(t.list("levels")[l])}</span><div class="meter"><span style="width:${pct}%"></span></div><span class="n">${done}/${xs.length}</span></div>`;
  }).join("");
  const sug = suggestions([...F, ...FL], S.progress, S.roles);
  const learningIn = (id) => S.roles.filter((r) => [1, 2].includes(prog(id)[r]))
    .map((r) => `${t("role_" + r)}: ${statusName(prog(id)[r])}`).join(" · ");
  $("#next").innerHTML = sug.length ? sug.map(({ it, why }) => `<button type="button" class="item s${why === "going" ? 1 : 0}" data-act="open" data-id="${esc(it.id)}">
      <span class="item-top"><b>${esc(nm(it))}</b>${dots(it.level)}</span>
      <span class="item-sub">${esc(why === "going" ? `${t("why_going")} · ${learningIn(it.id)}` : t("why_next"))}</span></button>`).join("")
    : `<p class="hint">${esc(t("next_none"))}</p>`;
  const pc = new Map();
  S.sessions.forEach((s) => (s.partners || []).forEach((p) => pc.set(p, (pc.get(p) || 0) + 1)));
  const top = [...pc].sort((a, b) => b[1] - a[1]).slice(0, 6);
  $("#partners").innerHTML = top.length ? `<table class="sum">${top.map(([p, n]) => `<tr><td><button type="button" class="link" data-act="partner" data-name="${esc(p)}">${esc(p)}</button></td><td class="n">${esc(t(n === 1 ? "n_session" : "n_sessions", { n }))}</td></tr>`).join("")}</table>`
    : `<p class="hint">${esc(t("no_partners"))}</p>`;
  $("#progress-empty").hidden = !!(tot.count || S.progress.size);
}

function renderData() {
  $("#restore-hidden").hidden = !S.hidden;
  $("#restore-hidden").textContent = t("restore_hidden", { n: S.hidden });
}

// ---------- actions ----------
const playerFrame = (v) => v.kind === "youtube"
  ? `<iframe class="yt" src="${esc(v.embed)}&autoplay=1" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen title="YouTube"></iframe>`
  : `<iframe src="${esc(v.embed)}" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups" title="Instagram"></iframe>`;

// Your photo of a figure or flow: shrunk to <= 1280 px and kept on the phone.
async function savePhoto(target, file) {
  try {
    const blob = await shrinkImage(file);
    const p = { id: uid(), target, blob, added: new Date().toISOString() };
    await put("photos", p);
    S.photos.unshift({ ...p, url: URL.createObjectURL(blob) });
    toast(t("photo_saved"));
  } catch {
    toast(t("photo_bad"));
  }
}

async function addPhoto(input) {
  const file = input.files?.[0];
  const target = input.dataset.id;
  input.value = "";
  if (!file || !S.items.has(target)) return;
  await savePhoto(target, file);
  refresh();
  renderSheet();
}

// A picked file for the editor or a new item: a photo (videos are no longer taken; anything else is refused).
// Some gallery apps send no MIME type: fall back to the file extension.
const isImage = (f) => /^image\//.test(f?.type || "") || (!f?.type && /\.(jpe?g|png|webp|gif|avif)$/i.test(f?.name || ""));
const fileTitle = (f) => String(f?.name || "").replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 60);
function mediaOf(file) {
  if (isImage(file)) return { newPhoto: file, newPhotoUrl: URL.createObjectURL(file) };
  return toast(t("media_bad"));
}

async function onClick(e) {
  const b = e.target.closest("[data-act]");
  if (!b) {
    if (e.target.id === "sheet") closeSheet();
    const g = e.target.closest("[data-goto]");
    if (g) goto(g.dataset.goto);
    return;
  }
  e.preventDefault();
  const { act, id } = b.dataset;
  switch (act) {
    case "filter": {
      const g = b.dataset.group, v = b.dataset.v;
      if (g === "kind") S.libf = { ...S.libf, ...cleanLibFilter({ kind: v, cat: S.libf.cat }) };
      if (g === "cat") S.libf = { ...S.libf, ...cleanLibFilter({ kind: S.libf.kind, cat: v }) };
      if (g === "status") S.libf.status = v;
      return renderLibrary();
    }
    case "open": return openSheet({ type: "item", id });
    case "close": return closeSheet();
    case "library": {
      openSheet({ type: "library" });
      await loadAP();
      if (S.sheet?.type === "library") renderSheet();
      return;
    }
    case "lib-tag":
      S.lib.tag = b.dataset.v;
      S.lib.n = LIB_PAGE;
      $$("[data-act=lib-tag]").forEach((x) => x.setAttribute("aria-pressed", x === b));
      $("#lib-list").innerHTML = libList();
      return;
    case "lib-more":
      S.lib.n += LIB_PAGE;
      $("#lib-list").innerHTML = libList();
      return;
    case "lib-play": {
      const a = (await loadAP()).find((x) => x[0] === b.dataset.ap);
      const v = videoInfo(apVideo(a?.[4]));
      const box = b.closest(".lib-row")?.querySelector(".embed");
      if (!v || !box) return;
      box.innerHTML = playerFrame(v);
      box.hidden = false;
      return b.remove();
    }
    case "lib-track": {
      const rec = await trackAP(b.dataset.ap);
      if (!rec) return;
      toast(t("lib_tracked", { x: nm(rec) }));
      refresh();
      if (S.sheet?.type === "library") $("#lib-list").innerHTML = libList();
      else renderSheet();
      return;
    }
    case "me-edit":
      S.editingMe = true;
      return renderFriends();
    case "me-save": {
      const name = $("#me-name").value.trim().slice(0, 40);
      if (!name) return toast(t("me_needed"));
      S.me = { ...S.me, id: S.me?.id || uid(), name, note: $("#me-note").value.trim().slice(0, 120) };
      setSetting("me", S.me);
      S.editingMe = false;
      schedulePush();
      return renderFriends();
    }
    case "sync-now":
      await pushMine();
      return pullFriends(true);
    case "share-me": return shareMine();
    case "copy-me": return copyMine();
    case "friend": return openSheet({ type: "friend", id });
    case "partner": {
      const fr = friendOf(b.dataset.name);
      return openSheet(fr ? { type: "friend", id: fr.id } : { type: "partner", name: b.dataset.name });
    }
    case "group": return openGroup(id);
    case "chat": return openSheet({ type: "chat", id, t: CID_RE.test(b.dataset.t || "") ? b.dataset.t : "" });
    case "group-new": return openSheet({ type: "group-new" });
    case "group-paste": {
      const inv = parseInvite($("#group-link").value);
      if (!inv) return toast(t("group_bad_link"));
      $("#group-link").value = "";
      return receiveInvite(inv);
    }
    case "group-create": {
      const name = cleanGroupName($("#group-name")?.value);
      if (!name) return toast(t("group_need_name"));
      return groupTask(async () => {
        const member = S.me?.name || name;
        const { id: gid, secret } = await createGroup(name, member, S.me.key);
        rememberGroup(gid, secret, { name, role: "owner", members: [{ handle: "0".repeat(16), name: cleanMemberName(member), role: "owner", joined: Date.now(), me: true }] });
        S.sheet = { type: "group", id: gid };
        groupsAutoOnce();
        toast(t("group_created"));
      });
    }
    case "group-join": {
      const { id: gid, secret } = S.sheet || {};
      const name = cleanMemberName($("#group-member")?.value);
      if (!name) return toast(t("group_need_name"));
      return groupTask(async () => {
        const g = await joinGroup(gid, secret, name, S.me.key);
        rememberGroup(gid, secret, g);
        setSetting("groupMember", name); // offered again next time you join
        await syncGroup(gid).catch(() => {}); // what is already shared in it
        S.sheet = { type: "group", id: gid };
        groupsAutoOnce();
        toast(t("group_joined", { x: g.name }));
      });
    }
    case "group-refresh": return refreshGroup(id);
    case "gshare": return shareItem(id, b.dataset.g || $("#gshare-sel")?.value);
    case "gshare-stop": return unshareItem(id, b.dataset.g);
    case "goto-groups":
      closeSheet();
      goto("friends");
      return $("#groups-card")?.scrollIntoView({ block: "start" });
    case "msg-send": return sendMessage(b.dataset.g, b.dataset.t || "");
    case "msg-del": {
      if (!confirm(t("msg_del_confirm"))) return;
      try {
        await ensureKey();
        await deleteMessage(b.dataset.g, b.dataset.m, S.me.key);
      } catch (e) {
        if (e?.status !== 404) return toast(groupError(e));
      }
      const tk = threadKey(b.dataset.g, b.dataset.t || ""), th = S.msgs.get(tk);
      if (th?.list) { // drop it here and stay in place, so older messages you loaded stay too
        S.msgs.set(tk, { ...th, list: th.list.filter((m) => m.id !== b.dataset.m) });
        return paintThread(b.dataset.g, b.dataset.t || "", true);
      }
      S.msgs.delete(tk);
      return loadThread(b.dataset.g, b.dataset.t || "");
    }
    case "msg-card": return sendCard(id, $("#card-sel")?.value || b.dataset.g);
    case "msg-older": return loadOlder(b.dataset.g, b.dataset.t || "");
    case "gitem-remove": {
      const it = S.items.get(id);
      if (!it?.group || !confirm(t("gitem_remove_confirm", { x: nm(it) }))) return;
      return groupTask(async () => {
        try {
          await unshareInGroup(it.group, it.cid, S.me.key);
        } catch (e) {
          if (e?.status !== 404) throw e;
        }
        await remove("community", it.id);
        await loadCommunity();
        closeSheet();
        refresh();
        toast(t("gitem_removed"));
      });
    }
    case "group-invite-new": {
      const g = S.groups.find((x) => x.id === id);
      if (!g || g.role !== "owner" || !confirm(t("group_invite_new_confirm"))) return;
      return groupTask(async () => {
        const secret = await newInvite(id, S.me.key);
        Object.assign(g, { secret, old: false });
        saveGroups();
        toast(t("group_invite_new_done"));
      });
    }
    case "group-remove": {
      const m = S.groupView.get(id)?.members.find((x) => x.handle === b.dataset.h && !x.me);
      if (!m || !confirm(t("group_remove_confirm", { x: m.name }))) return;
      return groupTask(async () => {
        try {
          await removeMember(id, m.handle, S.me.key);
        } catch (e) {
          if (e?.status !== 404) throw e; // already gone
        }
        await syncGroup(id);
        toast(t("group_removed", { x: m.name }));
      });
    }
    case "group-share": return shareGroup(id, false);
    case "group-copy": return shareGroup(id, true);
    case "group-leave": {
      const g = S.groups.find((x) => x.id === id);
      if (!g || !confirm(t(g.role === "owner" ? "group_close_confirm" : "group_leave_confirm", { x: g.name }))) return;
      return groupTask(async () => {
        const { closed } = await leaveGroup(id, S.me.key);
        await forgetGroup(id);
        closeSheet();
        toast(t(closed ? "group_closed" : "group_left"));
      });
    }
    case "friend-paste": {
      const code = snapFromText($("#friend-link").value);
      if (!code) return toast(t("friend_bad"));
      $("#friend-link").value = "";
      return receiveSnap(code);
    }
    case "friend-add": {
      const snap = S.sheet?.snap;
      if (!snap) return;
      await saveFriend({ ...snap, alias: $("#incoming-alias").value.trim().slice(0, 40) || snap.name });
      toast(t("friend_added", { x: snap.name }));
      return openSheet({ type: "friend", id: snap.id });
    }
    case "friend-del": {
      const fr = S.friends.find((f) => f.id === id);
      if (!fr || !confirm(t("friend_del_confirm", { x: fr.name }))) return;
      await remove("friends", id);
      S.friends = S.friends.filter((f) => f.id !== id);
      closeSheet();
      return refresh();
    }
    case "status": {
      const p = prog(id);
      p[b.dataset.role] = Number(b.dataset.v);
      await saveProgress(p);
      $$(`[data-act=status][data-role=${b.dataset.role}]`, b.parentElement).forEach((x) => x.setAttribute("aria-pressed", x === b));
      return refresh();
    }
    case "fav": {
      const p = prog(id);
      p.fav = !p.fav;
      await saveProgress(p);
      b.setAttribute("aria-pressed", p.fav);
      b.textContent = `${p.fav ? "★" : "☆"} ${t("fav")}`;
      return refresh();
    }
    case "log-today": return logToday(id);
    case "view": {
      S.view = { ...S.view, library: b.dataset.v === "grid" ? "grid" : "list" };
      setSetting("view", S.view);
      return renderLibrary();
    }
    case "lv":
    case "lv-all": {
      const tab = "library";
      S.hideLv = { ...S.hideLv, [tab]: act === "lv-all" ? [] : toggleLevel(S.hideLv[tab], b.dataset.v) };
      setSetting("hideLv", S.hideLv);
      return renderLibrary();
    }
    case "lv-fold": {
      const tab = "library", v = Number(b.dataset.v);
      S.foldLv = { ...S.foldLv, [tab]: toggleLevel(S.foldLv[tab], v) };
      setSetting("foldLv", S.foldLv);
      renderLibrary();
      // The list was redrawn: keep keyboard and screen-reader focus on the heading that was pressed.
      return $(`#lb-list [data-act="lv-fold"][data-v="${v}"]`)?.focus();
    }
    case "lib-clear":
      S.libf = { q: "", kind: "all", cat: "all", status: "all" };
      $("#lb-q").value = "";
      return renderLibrary();
    case "log-clear":
      S.logQ = "";
      $("#log-q").value = "";
      return renderLog();
    case "welcome": return openSheet({ type: "welcome" });
    case "ob-done":
      setSetting("onboarded", true);
      closeSheet();
      goto(b.dataset.v);
      if (b.dataset.v === "log") $("#s-min").focus();
      return;
    case "s-min":
      $("#s-min").value = b.dataset.v;
      return renderLog();
    case "s-focus":
      window.scrollTo(0, 0);
      return $("#s-min").focus();
    case "s-repeat": {
      const last = S.sessions[0];
      if (!last) return;
      S.draft.items = [...new Set([...S.draft.items, ...(last.items || []).filter((x) => S.items.has(x))])];
      if (!$("#s-min").value && last.minutes) $("#s-min").value = last.minutes;
      if (!$("#s-partners").value && last.partners?.length) $("#s-partners").value = last.partners.join(", ");
      renderLog();
      return toast(t("repeat_done"));
    }
    case "comm-get": return pullCommunity(true);
    case "comm-publish": return publishItem(id);
    case "comm-unpublish": return unpublishItem(id);
    case "comm-report": return reportItem(id);
    case "comm-copy": return copyItem(id);
    case "add-ref": {
      const inp = $("#ref-url");
      const url = findUrl(inp.value);
      if (!url) return toast(t("ref_bad"));
      if (!(await addRef(url, id))) toast(t("ref_dup"));
      refresh();
      return renderSheet();
    }
    case "del-ref": {
      await remove("refs", b.dataset.ref);
      S.refs = S.refs.filter((r) => r.id !== b.dataset.ref);
      refresh();
      return renderSheet();
    }
    case "preview": {
      const r = S.refs.find((x) => x.id === b.dataset.ref);
      const v = videoInfo(r?.url);
      const box = b.closest(".ref")?.querySelector(".embed");
      if (!v || !box) return;
      box.innerHTML = playerFrame(v);
      box.hidden = false;
      return b.remove();
    }
    case "play": {
      const v = videoInfo(S.items.get(id)?.video);
      if (!v) return;
      const wrap = document.createElement("div");
      wrap.className = "embed";
      wrap.innerHTML = playerFrame(v);
      return b.replaceWith(wrap);
    }
    case "zoom":
      return openZoom(b);
    case "zoom-close":
      return closeZoom();
    case "del-photo": {
      if (!confirm(t("photo_del_confirm"))) return;
      const p = S.photos.find((x) => x.id === b.dataset.photo);
      await remove("photos", b.dataset.photo);
      if (p) URL.revokeObjectURL(p.url);
      S.photos = S.photos.filter((x) => x !== p);
      refresh();
      return renderSheet();
    }
    case "new-any":
      return openSheet({ type: "new" });
    case "tree-view": {
      setSetting("treeView", b.dataset.v === "tree" ? "tree" : "list");
      renderSheet();
      return $(`[data-act="tree-view"][data-v="${b.dataset.v === "tree" ? "tree" : "list"}"]`)?.focus({ preventScroll: true });
    }
    case "tree-new":
      // A transition that starts at this figure (roadmap §9a): the person adds where it goes.
      return S.items.get(id)?.kind === "fig" ? openSheet({ type: "edit", item: newItem("flow", { type: "transition", steps: [id] }) }) : undefined;
    case "new-fig":
    case "new-flow": {
      const kind = act === "new-flow" ? "flow" : "fig";
      return openSheet({ type: "edit", item: newItem(kind, newFor(S.libf)[kind]) });
    }
    case "ref-new": {
      // A shared or saved link becomes the video of a new flow (or figure).
      const r = S.refs.find((x) => x.id === b.dataset.ref);
      if (!r) return;
      const kind = b.dataset.kind === "fig" ? "fig" : "flow";
      return openSheet({ type: "edit", item: newItem(kind, { name: (r.note || "").slice(0, 60), video: r.url, fromRef: r.id }) });
    }
    case "del-video": {
      if (!confirm(t("my_video_del_confirm"))) return;
      await deleteVideos(id);
      refresh();
      return renderSheet();
    }
    case "edit": {
      const it = S.items.get(id);
      return openSheet({ type: "edit", item: { ...it, steps: [...(it.steps || [])] } });
    }
    case "save-item": return saveItem();
    case "step-add": {
      const e2 = readEditor();
      const keep = $("#e-add").value;
      e2.steps.push(keep);
      renderSheet();
      // With known next figures the first one is already picked; otherwise keep the last choice, as before.
      if (!$("#e-add optgroup[data-next]")) $("#e-add").value = keep;
      return;
    }
    case "step-move": {
      const e2 = readEditor(), i = Number(b.dataset.i), j = i + Number(b.dataset.d);
      [e2.steps[i], e2.steps[j]] = [e2.steps[j], e2.steps[i]];
      return renderSheet();
    }
    case "step-del": {
      readEditor().steps.splice(Number(b.dataset.i), 1);
      return renderSheet();
    }
    case "reset-item": {
      await remove("items", id);
      S.items.set(id, SEED_BY_ID.get(id));
      refresh();
      return renderSheet();
    }
    case "del-item": {
      const it = S.items.get(id);
      if (!it || external(it)) return;
      if (!confirm(t(SEED_BY_ID.has(id) ? "hide_confirm" : it.pub ? "delete_pub_confirm" : "delete_confirm", { x: nm(it) }))) return;
      if (it.pub && !(await unpublishItem(id, false))) return;
      for (const gid of Object.keys(gshareOf(id))) if (!(await unshareItem(id, gid, false))) return;
      if (SEED_BY_ID.has(id)) {
        await put("items", { id, hidden: true });
        S.hidden++;
      } else {
        await remove("items", id);
        await remove("progress", id);
        S.progress.delete(id);
        for (const p of myPhotos(id)) await remove("photos", p.id);
        S.photos = S.photos.filter((p) => p.target !== id);
        await deleteVideos(id);
      }
      S.items.delete(id);
      closeSheet();
      return refresh();
    }
    case "s-add": {
      const v = $("#s-pick").value;
      if (v && !S.draft.items.includes(v)) S.draft.items.push(v);
      return renderLog();
    }
    case "s-quick":
      if (!S.draft.items.includes(id)) S.draft.items.push(id);
      return renderLog();
    case "s-del":
      S.draft.items = S.draft.items.filter((x) => x !== id);
      return renderLog();
    case "mood":
      S.draft.mood = S.draft.mood === Number(b.dataset.v) ? 0 : Number(b.dataset.v);
      return renderLog();
    case "s-edit": return editSession(id);
    case "s-cancel":
      resetDraft();
      return renderLog();
    case "s-remove": {
      if (!confirm(t("session_del_confirm"))) return;
      await remove("sessions", id);
      markChanged();
      S.sessions = S.sessions.filter((s) => s.id !== id);
      sortData();
      if (S.draft.editing === id) resetDraft();
      return refresh();
    }
    case "export": {
      const data = await exportAll();
      // Your profile (and sync key) moves with the backup, so a new phone keeps the same identity for friends.
      if (S.me) Object.assign(data, { me: S.me, sync: S.sync });
      if (S.groups.length) data.groups = S.groups; // with their invite secrets, so a restored phone can still invite
      if (Object.keys(S.gshares).length) data.gshares = S.gshares;
      const blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `acrolog-${today()}.json`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      return;
    }
    case "restore-hidden": {
      const hidden = (await all("items")).filter((i) => i.hidden);
      for (const h of hidden) await remove("items", h.id);
      await load();
      refresh();
      return toast(t("restored"));
    }
    case "delete-all": {
      if (!confirm(t("delete_all_confirm"))) return;
      if (S.me?.sid && syncConfigured()) {
        clearTimeout(pushTimer);
        try { await deleteSnap(S.me.sid, S.me.key); } catch { toast(t("sync_off_offline")); }
      }
      // You leave your groups (the ones you created are closed), and your published community flows are removed.
      if (S.me?.key && syncConfigured()) for (const g of S.groups) await leaveGroup(g.id, S.me.key).catch(() => {});
      S.groups = [];
      S.groupView.clear();
      S.gshares = {};
      S.gprog = {};
      S.crew.clear();
      S.unread.clear();
      crewAt.clear();
      clearTimeout(groupPushTimer);
      for (const it of [...S.items.values()].filter((i) => i.pub)) await unpublishItem(it.id, false).catch(() => {});
      await clearAll();
      S.me = null;
      S.thumbs = false;
      S.sync = false;
      await load();
      resetDraft();
      renderAll();
      return toast(t("deleted_all"));
    }
    case "check-update": {
      // Same check as when the app opens (autoUpdate), on demand: fetch sw.js and compare.
      const reg = await navigator.serviceWorker?.getRegistration();
      if (!reg) return toast(t("update_none"));
      try {
        await reg.update();
      } catch {
        return toast(t("update_offline"));
      }
      if (reg.installing || reg.waiting) {
        toast(t("update_found"));
        navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
      } else if (updatePending) location.reload(); // already downloaded: switch now
      else toast(t("update_latest"));
      return;
    }
    case "reload": return location.reload();
    case "install": {
      if (!S.install) return;
      S.install.prompt();
      S.install = null;
      return applyStatic();
    }
  }
}

async function onChange(e) {
  const el = e.target;
  if (el.id === "lang" || el.id === "ob-lang") {
    S.lang = el.value;
    setSetting("lang", S.lang);
    t = makeT(S.lang);
    return renderAll();
  }
  if (el.name === "roles" || el.name === "ob-roles") {
    S.roles = el.value === "both" ? ["base", "flyer"] : [el.value];
    setSetting("roles", S.roles);
    $$("[name=roles]").forEach((r) => { r.checked = r.value === el.value; });
    return refresh();
  }
  if (el.id === "thumbs" || el.id === "lib-thumbs") {
    S.thumbs = el.checked;
    setSetting("thumbs", S.thumbs);
    if (el.id === "lib-thumbs") $("#lib-list").innerHTML = libList();
    return refresh();
  }
  if (el.id === "share-sessions") {
    setSetting("shareSessions", el.checked);
    return schedulePush();
  }
  if (el.id === "sync-on") return setSync(el.checked);
  if (el.id === "comm-auto") return setSetting("commAuto", el.checked);
  if (el.id === "groups-auto") {
    setSetting("groupsAuto", el.checked);
    if (!el.checked) { S.unread.clear(); renderGroups(); }
    return;
  }
  if (el.id === "gprog-on" && GID_RE.test(el.dataset.id || "")) return setGroupProgress(el.dataset.id, el.checked);
  if (el.id === "friend-alias") {
    const fr = S.friends.find((f) => f.id === el.dataset.id);
    if (!fr) return;
    fr.alias = el.value.trim().slice(0, 40) || fr.name;
    await put("friends", fr);
    refresh();
    return renderSheet();
  }
  if (el.id === "item-notes") {
    const p = prog(el.dataset.id);
    p.notes = el.value.trim();
    return saveProgress(p);
  }
  if (el.dataset.change === "add-photo") return addPhoto(el);
  if (el.dataset.change === "e-media-file" && S.sheet?.type === "edit") {
    const file = el.files?.[0];
    el.value = "";
    const m = file && mediaOf(file);
    if (!m) return;
    const e = readEditor();
    if (m.newPhoto && e.newPhotoUrl) URL.revokeObjectURL(e.newPhotoUrl);
    Object.assign(e, m);
    return renderSheet();
  }
  if (el.dataset.change === "new-fig-media") {
    const file = el.files?.[0];
    el.value = "";
    const m = file && mediaOf(file);
    if (!m) return;
    return openSheet({ type: "edit", item: newItem("fig", { ...newFor(S.libf).fig, name: fileTitle(file), ...m }) });
  }
  if (el.dataset.change === "attach" && el.value) {
    const r = S.refs.find((x) => x.id === el.dataset.ref);
    if (!r) return;
    r.target = el.value;
    await put("refs", r);
    toast(t("ref_attached", { x: nm(S.items.get(r.target)) }));
    if (S.sheet?.type === "shared") closeSheet();
    return refresh();
  }
  if (el.id === "import" && el.files?.[0]) {
    try {
      const data = JSON.parse(await el.files[0].text());
      const n = await importAll(data);
      const me = data.me;
      if (me && typeof me.id === "string" && typeof me.name === "string") {
        S.me = { id: me.id.slice(0, 80), name: me.name.slice(0, 40), note: String(me.note || "").slice(0, 120), ...(typeof me.key === "string" && { key: me.key }), ...(/^[0-9a-f]{32}$/.test(me.sid || "") && { sid: me.sid }) };
        setSetting("me", S.me);
        S.sync = !!data.sync && !!S.me.key && !!S.me.sid;
        setSetting("sync", S.sync);
      }
      if (Array.isArray(data.groups)) {
        S.groups = cleanGroups([...S.groups, ...data.groups.filter((g) => !S.groups.some((x) => x.id === g?.id))]);
        saveGroups();
        if (data.gshares && typeof data.gshares === "object") {
          for (const [iid, m] of Object.entries(data.gshares)) {
            const ok = Object.fromEntries(Object.entries(m || {}).filter(([g, v]) => GID_RE.test(g) && /^c[0-9a-f]{15}$/.test(v?.cid || ""))
              .map(([g, v]) => [g, { cid: v.cid, at: String(v.at || "").slice(0, 30) }]));
            if (Object.keys(ok).length && !S.gshares[iid]) S.gshares[iid] = ok;
          }
          setSetting("gshares", S.gshares);
        }
      }
      await load();
      renderAll();
      toast(t("imported", { n }));
    } catch {
      toast(t("import_bad"));
    }
    el.value = "";
  }
}

// Web Share Target: Instagram → Share → AcroLog opens ./?text=...&url=... (see manifest.webmanifest).
async function handleShare() {
  const q = new URLSearchParams(location.search);
  if (![...q.keys()].length) return;
  const raw = [q.get("url"), q.get("text"), q.get("title")].filter(Boolean).join(" ");
  history.replaceState(null, "", location.pathname + "#figures");
  const code = snapFromText(raw);
  if (code) return receiveSnap(code);
  const inv = parseInvite(raw);
  if (inv) return receiveInvite(inv);
  const url = findUrl(raw);
  if (!url) return;
  const note = (q.get("title") || "").trim();
  const r = (await addRef(url, null, note && !note.startsWith("http") ? note : "")) || S.refs.find((x) => x.url === cleanUrl(url));
  refresh();
  if (r) openSheet({ type: "shared", ref: r.id });
}

// A friend's link opens the app at ./#add=<snapshot>.
function onHash() {
  const inv = parseInvite(location.hash);
  if (inv) {
    history.replaceState(null, "", location.pathname + "#friends");
    return receiveInvite(inv);
  }
  const see = parseSee(location.hash);
  if (see) return openSee(see);
  const code = snapFromText(location.hash);
  if (!code) return goto(location.hash.slice(1));
  receiveSnap(code); // goes to the Friends tab (and replaces the long hash)
}

async function init() {
  await load();
  renderAll();
  const incoming = snapFromText(location.hash);
  const invite = parseInvite(location.hash);
  const see = !incoming && !invite && parseSee(location.hash);
  if (invite) history.replaceState(null, "", location.pathname + "#friends");
  if (see) openSee(see);
  else goto(incoming || invite ? "friends" : location.hash.slice(1) || "library");
  await handleShare();
  if (incoming) receiveSnap(incoming);
  else if (invite) receiveInvite(invite);
  else if (see) setSetting("onboarded", true);
  else if (!S.sheet && !getSetting("onboarded", false) && !S.sessions.length && !S.progress.size) openSheet({ type: "welcome" });
  else setSetting("onboarded", true);
  document.addEventListener("click", onClick);
  document.addEventListener("change", onChange);
  $("#lb-q").addEventListener("input", (e) => { S.libf.q = e.target.value; renderLibrary(); });
  $("#session-form").addEventListener("submit", saveSession);
  document.addEventListener("keydown", (e) => {
    const box = e.target.dataset?.threadInput && e.target;
    if (box && e.key === "Enter" && !e.shiftKey && !e.isComposing && enterSends()) {
      e.preventDefault();
      box.closest(".thread")?.querySelector('[data-act="msg-send"]')?.click();
      return;
    }
    if (!$("#zoom").hidden && (e.key === "Escape" || (e.target.id === "zoom" && (e.key === "Enter" || e.key === " ")))) {
      e.preventDefault();
      return closeZoom();
    }
    if (e.key !== "Escape") return;
    if (S.sheet) closeSheet();
  });
  $("#acropedia-all").href = ACROPEDIA_ALL;
  window.addEventListener("hashchange", onHash);
  $("#log-q").addEventListener("input", (e) => { S.logQ = e.target.value; renderLog(); });
  $("#friend-q").addEventListener("input", (e) => { S.friendQ = e.target.value; renderFriends(); });
  document.addEventListener("input", (e) => {
    if (e.target.dataset?.threadInput) {
      S.msgDraft[e.target.dataset.threadInput] = e.target.value;
      fitComposer(e.target);
    }
    if (e.target.id !== "lib-q") return;
    S.lib.q = e.target.value;
    S.lib.n = LIB_PAGE;
    $("#lib-list").innerHTML = libList();
  });
  // Sync (only when turned on): catch up on open and when back online; flush pending uploads when leaving.
  // Community flows: checked when the app opens only after you asked for them once (Flows → Community).
  if (getSetting("commAuto", false)) pullCommunity();
  checkGroups(); // only if turned on (groupsAuto)
  if (syncOn()) {
    if (getSetting("changed", "") > getSetting("lastPush", "")) pushMine();
    pullFriends();
  }
  window.addEventListener("online", () => { if (syncOn()) { pushMine(); lastPull = 0; pullFriends(); } });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && pushTimer) pushMine();
    if (document.visibilityState === "visible") { pullFriends(); checkGroups(); }
  });
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    S.install = e;
    applyStatic();
  });
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("sw.js").then((reg) => {
      // A new version (found by the check below, the Settings button or the browser itself) installs in the
      // background; on a first install there is no controller yet, so nothing to switch.
      reg.addEventListener("updatefound", () => { if (navigator.serviceWorker.controller) updateReady(); });
      autoUpdate();
    }).catch(() => {});
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") autoUpdate(); });
  }
}

// ---------- updates ----------
// Each time the app opens or comes back to the screen (at most every 10 minutes), ask for sw.js again: the only
// thing sent is that request to the app's own address (GitHub Pages). Nothing is downloaded unless it changed.
const OPENED_AT = Date.now();
let lastUpdateCheck = 0;
async function autoUpdate() {
  if (!navigator.onLine || !navigator.serviceWorker?.controller || Date.now() - lastUpdateCheck < 10 * 60e3) return;
  lastUpdateCheck = Date.now();
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg?.update();
  } catch {} // offline or server unreachable: try again next time
}

// The new version takes over once installed (sw.js skips waiting). Right after opening, with nothing open, the app
// reloads into it; otherwise a bar offers to, so nothing you are doing is interrupted.
let updatePending = false;
function updateReady() {
  if (updatePending) return;
  updatePending = true;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (Date.now() - OPENED_AT < 15000 && !S.sheet && !document.activeElement?.matches?.("input, textarea, select")) location.reload();
    else $("#update-bar").hidden = false;
  }, { once: true });
}

init();
