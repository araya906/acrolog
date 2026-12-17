# AcroLog roadmap

Ideas that need more than one nightly change. Same rules as the rest of the app: offline first, no accounts, no
emails, no ads or trackers, everything from other people validated and escaped, free Cloudflare tier.

## 1. Groups (practice crews) with comments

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

**Status (2026-12-07):** first three steps built: bubbles with initials and day headings, a growing composer with a
send button (Enter sends on a computer) and a characters-left note, and a *New messages* line kept on the device.
Still to do: shared flow/figure cards inside the chat, a `before=` cursor for older messages. The chat moves to
its own panel in section 5.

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

Move group boards and item comments out of Friends into their own bottom tab, **Chats**: a list of conversations
(each group's board, plus items with comments), newest first, with the last message, its time and an unread count
(kept on the device: the time you last opened each chat). Unread counts are refreshed when the app opens or the tab
is opened, like friends' sync; no push notifications (a web push would need a push service and keys).
The bottom bar already has six tabs; to make room, combine Figures and Flows (section 7) or move Settings behind the
header.

## 6. Hide figures and flows by level

A per-level filter on the list: show or hide Basic, Intermediate, Advanced, Expert (chips with a tick, like the
status filter), remembered on the device. Optionally fold a level's heading (tap "Advanced 12" to collapse it). An
empty list caused by the filter says so and offers *Show all levels*.

## 7. One panel for figures and flows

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

## 10. Add a friend with a QR code

**Goal.** At a jam, two people add each other by pointing a phone at the other's screen, instead of sending a link by
WhatsApp.

**Feasible, with no new third-party scripts and no CSP change** (the code is drawn as inline SVG; the camera needs no
`connect-src`).

- **Show my code.** Friends → *Show my QR code*: a big QR of your friend link, with your name under it and a
  *Copy link* fallback. Drawn by a small QR encoder kept in the repo (`src/qr.js`: byte mode, error correction M), either
  written for AcroLog or a vendored MIT encoder recorded in NOTICE.md. Black on white with a quiet zone, also in dark
  mode, so cameras can read it.
- **Keep the code small.** Today a friend link (`#add=<data>`) carries the whole snapshot (statuses of every figure),
  often a few KB: too dense for a QR read from a screen. So the QR carries a *short* link instead:
  - with *Keep friends updated automatically* on: `#add-id=<sync id>`, and the friend's app downloads the snapshot
    from the Worker (`GET /v1/snaps?ids=…`, already exists). No server change.
  - with sync off: the snapshot without recent sessions; if it is still above ~1,200 bytes, the sheet says the QR
    needs sync on, or to share the link instead.
  - `src/social.js` learns to read `#add-id=` (validated like `ID_RE`, 32 hex); the app shows the friend as
    *waiting for their first sync* until the download arrives.
- **Scan.** Two ways, both needed:
  - **Phone camera app** (works everywhere): it reads the QR and opens the link, which opens AcroLog like a shared
    link does today. Caveat to say in the app: on iPhone the link opens in Safari, whose storage is separate from the
    AcroLog installed on the home screen; there, use the in-app scanner or *Paste a friend link*.
  - **In-app scanner**: Friends → *Scan a friend's code* uses the camera (`getUserMedia`, asked only when tapped,
    frames never stored or sent) with the browser's `BarcodeDetector` where it exists (Chrome on Android). Where it
    does not (iPhone Safari, Firefox), hide the button rather than ship a big decoder; revisit later.
- **Same rules as links**: anything decoded from a QR is untrusted and goes through `snapFromText` / `validateSnap`;
  only `https://araya906.github.io/acrolog/` links are accepted.
- **Group invites** (section 1) can reuse the same QR sheet for the `#join=` link.

**Open questions**: whether a vendored decoder for iPhone is worth its size; a *Show my QR* shortcut on the Progress
tab for jams.
