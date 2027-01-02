// Pure helpers (no DOM, no storage) so they are easy to test.

export const pad = (n) => String(n).padStart(2, "0");
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());
const parse = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

// Monday of the week, as YYYY-MM-DD.
export function weekKey(dateStr) {
  const d = parse(dateStr);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return ymd(d);
}

export function weekly(sessions, n = 12, now = today()) {
  const out = [];
  const start = parse(weekKey(now));
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(start);
    d.setDate(d.getDate() - 7 * i);
    out.push({ week: ymd(d), count: 0, minutes: 0 });
  }
  const idx = new Map(out.map((w, i) => [w.week, i]));
  for (const s of sessions) {
    const i = idx.get(weekKey(s.date));
    if (i === undefined) continue;
    out[i].count++;
    out[i].minutes += Number(s.minutes) || 0;
  }
  return out;
}

// Consecutive weeks with at least one session. The current week counts if it has one,
// otherwise the streak is still alive from last week.
export function streakWeeks(sessions, now = today()) {
  const weeks = new Set(sessions.map((s) => weekKey(s.date)));
  const d = parse(weekKey(now));
  if (!weeks.has(ymd(d))) d.setDate(d.getDate() - 7);
  let n = 0;
  while (weeks.has(ymd(d))) {
    n++;
    d.setDate(d.getDate() - 7);
  }
  return n;
}

export function totals(sessions) {
  return { count: sessions.length, minutes: sessions.reduce((a, s) => a + (Number(s.minutes) || 0), 0) };
}

// How often and when each figure/flow was last practised.
export function practice(sessions) {
  const m = new Map();
  for (const s of sessions) for (const id of s.items || []) {
    const p = m.get(id) || { count: 0, last: "" };
    p.count++;
    if (s.date > p.last) p.last = s.date;
    m.set(id, p);
  }
  return m;
}

// Best status across the roles the user trains.
export const statusOf = (prog, roles) => Math.max(0, ...roles.map((r) => prog?.[r] ?? 0));

export function statusCounts(items, progress, roles) {
  const c = [0, 0, 0, 0, 0];
  for (const it of items) c[statusOf(progress.get(it.id), roles)]++;
  return c;
}

// What to work on next: things already in progress first (closest to solid first),
// then not-started figures up to one level above the highest level you have solid.
export function suggestions(items, progress, roles, n = 5) {
  const st = (it) => statusOf(progress.get(it.id), roles);
  const solidMax = Math.max(1, ...items.filter((it) => st(it) >= 3).map((it) => it.level));
  // In progress in any trained role (e.g. solid as base but still learning as flyer).
  const learning = (it) => Math.max(0, ...roles.map((r) => progress.get(it.id)?.[r] ?? 0).filter((v) => v === 1 || v === 2));
  const going = items.filter((it) => learning(it) > 0)
    .sort((a, b) => learning(b) - learning(a) || a.level - b.level)
    .map((it) => ({ it, why: "going" }));
  const next = items.filter((it) => st(it) === 0 && it.level <= solidMax + 1)
    .sort((a, b) => a.level - b.level || (progress.get(b.id)?.fav ? 1 : 0) - (progress.get(a.id)?.fav ? 1 : 0))
    .map((it) => ({ it, why: "next" }));
  return [...going, ...next].slice(0, n);
}

// First http(s) link in a piece of text (Instagram's share sheet puts it in "text").
export function findUrl(text) {
  const m = String(text || "").match(/https?:\/\/[^\s<>"']+/);
  return m ? m[0].replace(/[).,]+$/, "") : null;
}

export function igInfo(url) {
  const m = String(url || "").match(/^https?:\/\/(?:www\.|m\.)?instagram\.com\/(?:[\w.]+\/)?(p|reels?|tv)\/([\w-]+)/i);
  if (!m) return null;
  const kind = m[1].toLowerCase().startsWith("reel") ? "reel" : "p";
  return { kind, code: m[2], url: `https://www.instagram.com/${kind}/${m[2]}/`, embed: `https://www.instagram.com/${kind}/${m[2]}/embed/` };
}

export const tagUrl = (tag) => `https://www.instagram.com/explore/tags/${encodeURIComponent(String(tag).replace(/^#/, "").replace(/\s+/g, ""))}/`;

// Levels hidden on the Figures and Flows lists (roadmap §6), remembered on the device as { figures: [..], flows: [..] }.
// Anything stored is untrusted: only the levels 1–4 survive, once each, in order.
const LV = [1, 2, 3, 4];
// Since the Library tab (roadmap §7) there is also a "library" list; a device that has none yet starts from the levels
// it hid (or folded) on both old tabs, so nothing it showed before disappears.
export function cleanHiddenLevels(v) {
  const one = (a) => (Array.isArray(a) ? LV.filter((l) => a.some((x) => Number(x) === l)) : []);
  const figures = one(v?.figures), flows = one(v?.flows);
  const library = Array.isArray(v?.library) ? one(v.library) : figures.filter((l) => flows.includes(l));
  return { figures, flows, library };
}

// Hide a level that is shown, show it again when it is hidden.
export const toggleLevel = (hidden, level) => {
  const l = Number(level);
  if (!LV.includes(l)) return hidden.slice();
  return hidden.includes(l) ? hidden.filter((x) => x !== l) : LV.filter((x) => x === l || hidden.includes(x));
};

// Split a list into what is shown and how many items the hidden levels take away.
export function splitByLevel(list, hidden) {
  const shown = list.filter((it) => !hidden.includes(it.level));
  return { shown, hiddenN: list.length - shown.length };
}

// Group a list under its level headings (roadmap §6b): only levels that have items, in order, each marked folded or not.
// Folded levels keep their count so the heading can say how many sit inside.
export function levelGroups(list, folded = []) {
  return LV.map((level) => ({ level, items: list.filter((it) => it.level === level), folded: folded.includes(level) }))
    .filter((g) => g.items.length);
}

// One Library tab for figures and flows (roadmap §7). Its type filter: every figure and flow, only figures, one flow
// type, or the community ones. The category filter (L-basing, standing...) only narrows figures.
export const LIB_KINDS = ["all", "fig", "transition", "flow", "washing", "pop", "community"];
const LIB_CATS = ["lbase", "standing", "therapeutic", "trio"];

// A filter from anywhere (old links, remembered values) made safe: unknown kinds and categories fall back to "all".
export function cleanLibFilter(v) {
  const kind = LIB_KINDS.includes(v?.kind) ? v.kind : "all";
  const cat = kind === "fig" && LIB_CATS.includes(v?.cat) ? v.cat : "all";
  return { kind, cat };
}

// Old tab names in links and bookmarks (#figures, #flows) open the Library with the matching filter.
export const libFilterForTab = (tab) => (tab === "figures" ? { kind: "fig", cat: "all" } : { kind: "all", cat: "all" });

// Whether a figure or flow passes the type and category filters. "community" keeps only community items; the other
// kinds keep them too (the app passes only the community items you track, as the old Figures and Flows tabs did).
export function libKindMatch(it, { kind, cat }) {
  if (!it) return false;
  if (kind === "community") return !!it.community;
  if (kind === "all") return it.kind === "fig" || it.kind === "flow";
  if (kind === "fig") return it.kind === "fig" && (cat === "all" || it.cat === cat);
  return it.kind === "flow" && it.type === kind;
}

// Library → + New (roadmap §7b): which choice to offer first, and what to fill in, from the Library's type filter.
// Figures (one category or all) start a figure in that category; a flow type starts a flow of that type; All and
// Community keep the figure first and preset nothing.
const NEW_FLOW_TYPES = ["transition", "flow", "washing", "pop"];
export function newFor(f) {
  const { kind, cat } = cleanLibFilter(f);
  if (kind === "fig") return { first: "fig", fig: cat === "all" ? {} : { cat }, flow: {} };
  if (NEW_FLOW_TYPES.includes(kind)) return { first: "flow", fig: {}, flow: { type: kind } };
  return { first: "fig", fig: {}, flow: {} };
}

// A tree of figures (roadmap §9a): the figures that follow one figure in some flow. Every pair of consecutive steps
// A → B in a flow is a known move; `via` lists the flows that teach it (each once), most-taught moves first, then in
// the order the flows came. Steps that are not figures (isFig false), repeats (A → A) and broken flows are skipped.
export function nextFigures(id, flows, isFig = () => true) {
  const out = new Map();
  for (const fl of Array.isArray(flows) ? flows : []) {
    const s = Array.isArray(fl?.steps) ? fl.steps : [];
    for (let i = 0; i < s.length - 1; i++) {
      const to = s[i + 1];
      if (s[i] !== id || to === id || typeof to !== "string" || !isFig(to)) continue;
      if (!out.has(to)) out.set(to, []);
      const via = out.get(to);
      if (!via.includes(fl.id)) via.push(fl.id);
    }
  }
  return [...out].map(([to, via]) => ({ id: to, via })).sort((a, b) => b.via.length - a.via.length);
}

// Two-level tree of figures (roadmap §9c): the figures that follow `id` (as nextFigures), each with the figures that
// follow it in turn. Going back to `id` is left out of the second level, so the tree never loops to its root.
export function figureTree(id, flows, isFig = () => true) {
  return nextFigures(id, flows, isFig).map((n) => ({ ...n, next: nextFigures(n.id, flows, isFig).filter((m) => m.id !== id) }));
}

// Flow editor step picker (roadmap §9b): the figure ids known to follow `last` in the other flows (most-taught first),
// then every other figure in the given order. `skip` is the flow being edited, so it never suggests its own moves.
export function stepChoices(last, flows, allIds, skip = "") {
  const ids = Array.isArray(allIds) ? allIds.filter((x) => typeof x === "string") : [];
  const known = new Set(ids);
  const others = (Array.isArray(flows) ? flows : []).filter((fl) => fl && fl.id !== skip);
  const next = typeof last === "string" && last ? nextFigures(last, others, (id) => known.has(id)).map((n) => n.id) : [];
  const first = new Set(next);
  return { next, rest: ids.filter((id) => !first.has(id)) };
}

// Indexes i (≥ 1) of steps whose move from steps[i - 1] appears in none of the other flows (e.g. Star → Whale).
// Repeated figures are not flagged. A note only: the flow stays valid.
export function stepGaps(steps, flows, skip = "") {
  const s = Array.isArray(steps) ? steps : [];
  const others = (Array.isArray(flows) ? flows : []).filter((fl) => fl && fl.id !== skip);
  const edges = new Set();
  for (const fl of others) {
    const xs = Array.isArray(fl.steps) ? fl.steps : [];
    for (let i = 0; i < xs.length - 1; i++) edges.add(xs[i] + "\u0000" + xs[i + 1]);
  }
  const out = [];
  for (let i = 1; i < s.length; i++) if (s[i] !== s[i - 1] && !edges.has(s[i - 1] + "\u0000" + s[i])) out.push(i);
  return out;
}
