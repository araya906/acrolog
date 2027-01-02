**Status (2027-01-02):** steps 1–3 of 4 built. Steps: (a) *Next from here* in every figure's sheet; (b) the flow
editor's step picker offers the known next figures first and notes a step with no known way from the previous one;
(c) a small two-level tree view in the same sheet; (d) hand-written `next` edges in `src/catalog.js` (to be written
by hand and reviewed by the owner: no invented moves).
# AcroLog roadmap

Ideas that need more than one nightly change. Same rules as the rest of the app: offline first, no accounts, no
emails, no ads or trackers, everything from other people validated and escaped, free Cloudflare tier.

## 1. Groups (practice crews) with comments

**Status (2026-12-21):** section complete. Built: create/join/leave with an invite link (0003), flows and figures shared only in a
group, the board and item comments (0004), **shared progress, step 1** (0005): a per-group *Show my progress
to this group* switch, one snapshot per member (statuses and totals; the server drops the sync id and sessions)
updated a few seconds after each change, and a *Crew progress* list with what you could train together with each
member; (a) the **crew-wide view** in every figure and flow sheet: *In my groups* lists who (among members
showing their progress) has it, as base and as flyer, and in which group (`crewOn` in `src/social.js`; read-only,
at most once every 5 minutes per group; no Worker change); and now (b) **organiser tools**: *Remove* next to each
member (`DELETE /v1/groups/:id/members/:handle`, same clean-up as leaving) and *Make a new invite link*
(`POST /v1/groups/:id/secret`: old links stop working, members stay). `GET /v1/groups/:id` returns the first 8 hex
of the invite hash, so a member whose saved link is old is told to ask the organiser instead of sharing a dead link.
No migration. And (c) **check groups on open** (setting *Check my groups when the app opens*, turned on by
your first create or join, can be turned off): one `GET /v1/groups` drops groups you were removed from or that were
closed (with a toast naming them) and updates names and member counts (`mergeMine` in `src/groupcheck.js`); then,
for up to 20 groups, their shared items and the board, to show *New: n* on each group and a dot on the Friends tab
(`unreadCount`, against the on-device `msgSeen`). Read-only, at most every 10 minutes, no Worker change. Left out on
purpose: push notifications (see open questions) and unread counts for item comments (they move to the Chats panel,
section 5).

**Goal.** A jam crew, class or festival group shares flows and progress in one place and can comment on them, without
anyone creating an account.

**How it could work (Worker + D1, same model as sync and community flows):**

- **Create a group**: the app makes a random group id and a random *invite secret*. The invite link is
  `https://araya906.github.io/acrolog/#join=<id>.<secret>` (shared by WhatsApp/Signal, like friend links). The
  server stores only `sha256(secret)`; anyone with the link can join, and the creator can rotate the secret to
  stop old links working.
- **Members** are identified by their existing sync id (`sha256(key)` cut to 32 hex), with the name they choose
  for the group. Joining = `POST /v1/groups/:id/members` with the invite secret and the Bearer key. Leaving deletes
  the membership; the creator (or admins) can remove members.
- **Shared progress**: members who opt in post their snapshot to the group (the same snapshot friend sync already
  uses), so "who can base this / who wants to fly this" works for the whole crew at once.
- **Group flows and figures**: groups of friends share flows and figures. When sharing, the author picks where it
  goes: **this group** (one or more of their groups) or **the whole community**. Both reuse `src/flowcheck.js`.
  Members can update a group item together (last write wins, with `updated` shown).
- **Only the author can take a group item public.** A flow or figure shared only in a group is private to that
  group: nobody but its author can publish it to the community.
  - In the app, the *Share with the community* button and the editor tick box are shown only on items you created.
    A group item you saved as your own (*Make it mine*) keeps its origin (`from: <group>/<id>`), and for such a copy
    the app hides publishing and explains that only the author can share it with the community.
  - On the server, every group item stores a fingerprint (sha256 of its normalised name and steps, or name and
    category for a figure). `POST /v1/flows` refuses with `403 group_only` when the fingerprint matches a group item
    whose author is not the caller. Edits made by other members do not change who the author is.
  - The author can still publish it to the community at any time; the group copy then links to the community one.
  - Limit (to say plainly in the app): this keeps honest members from publishing by mistake, but it cannot stop
    someone from retyping a flow by hand. Group content is shared in trust, like a message in a group chat.
- **Comments**: on a group flow or figure, `POST /v1/groups/:id/comments` `{ target, text }`, max ~500 chars,
  cleaned like flow descriptions (control/bidi characters out, escaped on render). Listing is incremental
  (`?since=` cursor, like community flows). Authors can delete their own comments; admins can delete any.
  Rate limits per member and per network, like flows.
- **Privacy**: reading anything needs membership (Bearer key of a member). Nothing is public. Leaving the group or
  "Delete all my data" removes your memberships, snapshot copies and comments.
- **D1 tables** (migration 0003): `groups(id, secret_hash, name, created, owner)`,
  `group_members(group_id, member, name, role, joined)`, `group_items(group_id, id, kind, data, author, fingerprint, updated)`,
  `group_comments(id, group_id, target, author, text, created, deleted)`.
- **App**: a *Groups* section in Friends (list, invite link, members, crew progress), a *Comments* block in a
  flow's sheet when it belongs to a group, and the same "check when the app opens" opt-in as community flows.

**Open questions**: notifications (a web push needs a push service and keys: probably skip and check on open),
moderation inside groups (admins), maximum group size (e.g. 100).

## 2. Sharing your own videos

Own videos now stay on the phone (IndexedDB, never uploaded). Sharing them with a group or the community would need
file storage (Cloudflare R2: 10 GB free) plus size limits, transcoding limits and moderation of uploaded media, which
is a bigger privacy and abuse surface. Until then, the suggested way is: upload the clip to YouTube (unlisted) or
Instagram and use that link as the flow's video, which community flows already support.

## 3. Share to AcroLog on iPhone

The Web Share Target (Instagram/YouTube → Share → AcroLog) works on Android once the app is installed. iOS Safari
does not support share targets for web apps; there, copy the link and paste it in Flows (+ New flow → Video link) or
inside any figure.

## 4. Chat that feels like a messaging app

**Status (2026-12-23):** section complete. Built: bubbles with initials and day headings, a growing composer with a
send button (Enter sends on a computer) and a characters-left note, a *New messages* line kept on the device;
**older messages** (`GET …/messages` says `more`, `before=<created>-<id>` and `limit=1…100` page back, *Show older
messages* adds the previous 100 above without jumping, at most 1,000 kept while open; no migration); and now
**cards**: every figure and flow sheet has *Post in a group chat* (for built-in items, items shared in that group,
and community ones), which posts a two-line message, the name and `<app>#see=<ref>`. The board and comments show it
as a card (picture or icon, name, kind, level) that opens the item's sheet; when this phone doesn't have it, the card
says so. Opening the link in a browser opens the sheet too. Older apps just show the text. `ref` is a built-in id or a
server item id, never your own unshared item. Helpers `cardText`, `parseCard`, `parseSee`, `okRef` in
`src/groupcheck.js`. No Worker change. The chat moves to its own panel in section 5.

**Goal.** Group boards and item comments (migration 0004) work, but they read like a form. They should feel like
WhatsApp or Instagram DMs.

- Message bubbles: yours on the right in the accent colour, others on the left with name and initials avatar; times
  grouped ("Today", "Yesterday", date) using `src/dates.js`; consecutive messages from one person grouped.
- Composer fixed at the bottom (above the keyboard), growing textarea, send button, Enter sends on desktop only;
  keep the 500-character limit with a counter near the end.
- Auto-scroll to the newest message, "new messages" divider since the last visit, pull to load older (the API already
  returns the last 100; add a `before=` cursor if more are needed).
- Long-press (or a ⋯ button for keyboard and screen readers) to delete your own message; the organiser can delete any.
- A shared flow or figure posted in the chat shows as a small card (name, level, thumbnail) that opens its sheet.
- Keep the rules: members only, text escaped, deleted after 30 days, no read receipts or typing indicators (they
  would need more server writes and leak activity).

## 5. A Chats panel

**Status (2026-12-26):** section complete (steps 1–3 built). Steps: (a) a **Chats** bottom tab with each group's board as a
conversation, Settings moved to a gear in the header; (b) items with comments in the same list, with their own unread
counts; (c) tidy-up: what is left of boards and comments in Friends and in item sheets points to Chats.
Built in (a): the bottom bar's Settings slot is now **Chats** (Settings opens from the gear in the header; `#data`
links still work). Chats lists your groups newest message first: initials, name, the last message (cards show
*shared “name”*), its time, and the unread count, with the dot on the Chats tab instead of Friends. Opening the tab
loads each board (read-only, up to 20 groups, at most once a minute); a row opens the board as its own sheet with a
*Group details* button, and the group sheet now links to the chat instead of holding the board. Helpers
`chatPreview` and `chatOrder` in `src/groupcheck.js`. No Worker change.
Built in (b): every shared flow or figure with comments is its own row in Chats, mixed with the boards newest first:
its picture icon, name, *Comments · group*, the newest comment and its own unread count (others' comments since you
last opened that thread, kept on the device in `msgSeen`); the tab dot counts them too. A row opens the comments as a
chat sheet with *Open it* (the item's sheet) and *Group details*. One new read-only Worker route per group,
`GET /v1/groups/:id/threads` (at most 50 threads: newest comment, times of the newest 50 by others, count), called
when the Chats tab loads; an older Worker just gives no item rows. Helpers `cleanThread(s)`, `threadUnread` and
`chatEntries` in `src/groupcheck.js`, tests in `server/test/threads.test.mjs`. No migration.
Built in (c): item sheets no longer hold the comments; where a flow or figure is shared in a group, its sheet shows a
*Comments* button that opens that thread in Chats, with its count and new comments once Chats has loaded that
group (*Write the first comment* when there are none, *Open the comments in Chats* before it has loaded). The
Groups card in Friends has *Open your group chats* with the total of new messages. Helper `threadSummary` in
`src/groupcheck.js`. No Worker change.

Move group boards and item comments out of Friends into their own bottom tab, **Chats**: a list of conversations
(each group's board, plus items with comments), newest first, with the last message, its time and an unread count
(kept on the device: the time you last opened each chat). Unread counts are refreshed when the app opens or the tab
is opened, like friends' sync; no push notifications (a web push would need a push service and keys).
The bottom bar already has six tabs; to make room, combine Figures and Flows (section 7) or move Settings behind the
header.

## 6. Hide figures and flows by level

**Status (2026-12-28):** section complete (steps 1–2 built). Steps: (a) level chips on Figures and Flows; (b) fold a
level's heading.
Built in (a): under the filters of Figures and of Flows, a row of four chips (Basic, Intermediate, Advanced, Expert),
shown ones pressed with a tick, hidden ones struck through; tapping one hides or shows that level on that tab. Remembered
on the device per tab (setting `hideLv`), applied to the Community lists too. The count says how many more sit in hidden
levels; when everything that matches is hidden, the list says so and offers *Show all levels*. Helpers
`cleanHiddenLevels`, `toggleLevel`, `splitByLevel` in `src/stats.js`, tests in `server/test/levels.test.mjs`.
Built in (b): each level heading (*Advanced 15*) is a button with a caret; tapping it folds the level (the heading stays,
with its count and *folded*) or unfolds it, in list and grid view and on the Community lists. Remembered per tab (setting
`foldLv`, cleaned like `hideLv`); focus stays on the heading after a tap. Helper `levelGroups` in `src/stats.js`, tests in
the same file. No Worker change in either step.

A per-level filter on the list: show or hide Basic, Intermediate, Advanced, Expert (chips with a tick, like the
status filter), remembered on the device. Optionally fold a level's heading (tap "Advanced 12" to collapse it). An
empty list caused by the filter says so and offers *Show all levels*.

## 7. One panel for figures and flows

**Status (2026-12-30):** section complete (steps 1–2 built). Steps: (a) the **Library** tab: one list, search and filters for both;
(b) one *+ New* that asks figure or flow, and the last tidy-up.
Built in (a): the Figures and Flows tabs are one **Library** tab (bottom bar: Library, Log, Progress, Friends, Chats).
One search over both (figure names, tags, descriptions; flow steps and authors as before), a type filter row
*All · Figures · Transition · Flow · Washing machine · Pops & whips · Community*, the category row (L-basing, standing,
therapeutic, trios) only when *Figures* is picked, and the status and level filters for every kind (level chips and
folded headings from §6 now apply to the Library). Each card has a small figure or flow glyph (with a screen-reader
label). *Community* lists downloaded figures and flows together. Old links `#figures` and `#flows` open the Library
filtered to figures or to everything; the list/grid choice carries over from the old Figures tab, and hidden or folded
levels from the levels both old tabs had hidden or folded. Stored data, backups and sync are unchanged. The Library
still shows *+ New figure* and *+ New flow* side by side until step (b). Helpers `cleanLibFilter`, `libFilterForTab`,
`libKindMatch` in `src/stats.js`, tests in `server/test/library.test.mjs`. No Worker change.
Built in (b): the Library has one **+ New** button that opens *Add to your library* with three choices: *New figure*,
*New flow* and *New figure from my photo*, each with one line saying what it is. The kind the Library is filtered to
comes first (highlighted) and is filled in: a flow type (*Transition*, *Flow*, *Washing machine*, *Pops & whips*) starts
a flow of that type, a figure category (e.g. *Trios*) a figure in it; the editor can still change it. The Community
empty state uses the same button. Tidy-up: texts that still sent people to the old Figures tab (a shared link waiting,
the Progress empty state) now say Library, and an unused string was removed. Helper `newFor` in `src/stats.js`, tests in
`server/test/library.test.mjs`. No Worker change.

Today figures and flows are two tabs with nearly the same list, search, filters and list/grid switch. Merge them into
one **Library** (or *Moves*) tab:

- One search over both; a type filter row: *All · Figures · Transitions · Flows · Washing machines · Pops & whips ·
  Community*, plus the category (L-basing, standing, therapeutic, trios) and the level and status filters.
- Cards keep a small badge for the kind (figure vs flow) so they are still told apart; *+ New* asks figure or flow.
- Stored data does not change (figures and flows stay separate in IndexedDB, backups and sync); only the UI merges.
  Old links and remembered filters (`view`, `flowType`, `fig.cat`) map onto the new filter.
- Frees a bottom-tab slot for Chats (section 5).

## 8. Report a problem with the app

Let people flag mistakes such as a thumbnail or photo that doesn't match the flow, a wrong step, a broken video link,
a wrong level, or a translation error.

- A *Report a problem* link in every figure and flow sheet (pre-filled with its id and the problem kind) and one in
  Settings for anything else. Kinds: wrong photo/thumbnail, wrong steps, broken link, wrong level, translation,
  other; plus an optional note (500 chars). App version (`sw.js` VERSION) and language are attached; nothing else
  about the person.
- Two possible routes, to decide:
  - **No server**: open a prefilled GitHub issue (`https://github.com/araya906/acrolog/issues/new?title=…&body=…`).
    Zero backend, but the person needs a GitHub account and leaves the app.
  - **Worker**: `POST /v1/feedback` into a new D1 table (migration), rate limited per key and per network like
    flow reports, readable only with `MOD_KEY` (`GET /v1/mod/feedback`). Works for everyone; the owner reads it
    with the moderation commands.
- Built-in content is fixed in `src/catalog.js` / `src/photos.js` in a normal change; community items keep their
  existing report flow.

## 9. A tree of figures: what can come next

**Status (2027-01-01):** steps 1–2 of 3 built. Steps: (a) *Next from here* in every figure's sheet; (b) the flow
editor's step picker offers the known next figures first and notes a step with no known way from the previous one;
(c) hand-written `next` edges in `src/catalog.js` and a small two-level tree view.
Built in (a): a figure's sheet lists **Next from here**: every figure that follows it in one of your flows (built-in,
your own, tracked community and group flows), with its status and *via* the flows that teach the move (up to three,
then *+n more*), most-taught first; tap a figure or a flow to open it. A figure with no known next moves says so, and
*+ Start a transition from here* opens a new Transition whose first step is this figure. Helper `nextFigures` in
`src/stats.js`, tests in `server/test/tree.test.mjs`. No Worker change.
Built in (b): in the flow editor, once a flow has a step, the step picker starts with *After <last step>*: the figures
your other flows (built-in, your own, tracked community and group flows; never the flow being edited) go to from it,
most-taught first, and the first one is already picked; then *All figures*. When nothing is known from the last step
the picker is the plain list as before. A step that none of those flows reaches from the one before (e.g. Star →
Whale) gets a note under it, *No known transition Star → Whale in your flows yet. Add one in between?*; repeated
figures are not flagged, and saving is never blocked. Helpers `stepChoices` and `stepGaps` in `src/stats.js`, tests in
`server/test/tree.test.mjs`. No Worker change.

Built in (c): *Next from here* has a **List · Tree** switch (remembered on the device). *Tree* shows each next figure
with, under it, the figures your flows go to after that one (two moves deep, drawn as nested lists with plain CSS
lines, no canvas), up to five per branch then *+n more*; moves back to the sheet's own figure are left out so the
tree never loops, and a branch with nothing known after it says so. Helper `figureTree` in `src/stats.js`, tests in
`server/test/tree.test.mjs`. No Worker change.

**Goal.** From one figure, show the figures that make sense next (and how to get there), so that from *star* you are
pointed to the transitions that exist, not straight to *whale*.

- **Data we already have.** Every flow is an ordered list of built-in figure ids, so each pair of consecutive steps is
  a known move A → B. Today the built-in flows give 39 such edges across 27 figures (58 flows with two or more steps);
  the 52 washing machines have empty steps on purpose, so they add nothing until people fill them in.
- **Graph.** Nodes = figures, edges = "A → B appears in a flow", labelled with the flows that contain it (so the tree
  can say *via Throne → …*) and with direction (most transitions are not symmetric). Built in the app from built-in
  flows plus your own and tracked community flows; nothing new on the server. A pure helper in `src/stats.js` style
  (`nextFigures(id)`), testable in Node.
- **When creating a flow (main use).** In the flow editor, after you add a step, the step picker shows first the
  figures that are known to follow the last one (*Next from Star: …*), then the rest. A step with no known way from
  the previous one (e.g. Star → Whale) gets a gentle note, *No known transition between these two; add one in
  between?*, never a block: the flow is still yours.
- **UI.** In a figure's sheet: *Next from here*: a list of figures you can go to, each with the flow(s) that teach the
  move and your status there; tap to jump. Later, a small tree view (2 levels deep) in the same sheet. A figure with no
  known next moves says so and suggests creating a transition.
- **Curated edges.** For moves that are common but not in any flow yet, add an optional `next: [ids]` to figures in
  `src/catalog.js`, written by hand and reviewed (no invented links). Edges between levels far apart (e.g. Basic →
  Expert) can be flagged as needing an intermediate figure.
- **Open questions**: whether to weigh edges by how many flows use them; whether community flows should count before
  enough people track them (spam); how to show the tree at 375 px without a canvas library (plain nested lists first).
