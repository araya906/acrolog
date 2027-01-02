# AcroLog

Mobile app (installable web app, Android first) to track your acroyoga progress. Built the same way as VespaControl:
no build step, vanilla ES modules, IndexedDB on the device, no server, works offline.

- **Figures** (56): L-basing, standing, therapeutic, trios; levels Basic → Expert. For each figure, track your status
  **as base and as flyer**: Not started → Learning → With spotter → Solid → Mastered. Notes, goal star, edit or add your own.
  20 figures come with credited reference photos (Wikimedia Commons), many link to a Partner Acrobatics tutorial,
  and you can **add your own photos** (camera or gallery; shrunk to ≤1280 px and kept on the device).
- **Flows** (93): transitions, flows, 52 washing machines and 20 **pops & whips** (dynamic transitions such as bird pops,
  pops to hand to hand and reverse pops, each with a safety note: a spotter is strongly recommended), as ordered steps of figures, tracked the same way.
  Washing machines include their **video** (from Acropedia, tap to play) and Acropedia page; their steps start empty on
  purpose: watch the video and add the steps the way your teacher breaks them down. Any flow can have a video link.
- **Acropedia library**: all 1,147 washing machines listed on Acropedia, searchable by name, family and tag, each with
  its video (tap to play) and Acropedia page. **+ Track** adds one to your flows. Optional YouTube thumbnails (off by default).
- **Friends, without accounts**: set your name, then **Share my progress**. It sends a link (WhatsApp, Signal…) that
  holds a compressed snapshot of your statuses and totals (optionally your last 10 sessions; never partner names or notes)
  after the `#`, so it never reaches any server. Opening a friend's link adds them; a **newer link replaces the older one**,
  and the app reminds you to *share an update* when your progress has changed since you last shared. For each friend:
  sessions practised together (matched to the name you write in Partners), what you are both ready to train (one bases,
  the other flies), what they can help you with and what you can help them with, and their recent sessions. Figures show
  which friends can do them. Partners from your log who haven't shared yet are listed too.
- **Automatic sync (optional)**: with the small sync server in `server/` deployed (free Cloudflare Worker + D1, see
  [server/README.md](server/README.md)) and its address in `src/config.js`, each person can turn on *Keep friends updated
  automatically*. Progress then uploads a few seconds after each change, and friends' updates arrive when the app opens,
  with no links to resend. Off by default; turning it off deletes your copy from the server. Backups carry your profile.
- **Community flows and figures (optional)**: publish a flow or figure you created (open it → *Share with the community*,
  or tick it in the editor) and anyone can get it in Library → **Community** (figures and flows together), where it can be
  tracked like any other (your photos are never uploaded); updates and removals reach everyone the next
  time they check. Only the flow (built-in figures as steps) and your name are shared, signed with your sync key so only
  you can update or unpublish it. Report anything wrong or unsafe: a flow is hidden after reports from several people.
  Needs the sync Worker (see [server/README.md](server/README.md)); downloading sends nothing about you, and the app checks
  on start only after you asked for community flows once (a setting you can turn off). The flow editor has a
  *Share with the community when I save* tick box (off by default), so you choose per flow whether it is uploaded.
- **Groups (optional, first step)**: Friends → **Groups** → *Create a group* gives an invite link
  (`…#join=<id>.<secret>`) to send to your jam, class or festival crew; opening it (or pasting it) joins with the name you
  choose. Each group shows its members; leaving removes you, and the organiser leaving closes the group for everyone. The
  organiser can **remove a member** and **make a new invite link** (old links stop working; members who still have the
  old one are told to ask for the new one).
  Members only, nothing public; the server stores the group name, members' chosen names and `sha256` of the invite
  secret. **Share a flow or figure only with a group**: any built-in or own one → *Share with a group* in its sheet, or tick the group in the editor when creating or editing; members see it in the
  group and can track or copy it, but only you can update it, stop sharing it or take it to the community (the server
  refuses a community publish of someone else's group item). Each group has a **board** for messages, opened from the **Chats** tab (one row per group, newest message first, with its last message, time and new-message count), shown like a messaging app (bubbles, day headings, a *New messages* line since your last visit, *Show older messages* to scroll back past the last 100; *Post in a group chat* in any figure or flow sheet puts it on the board as a card that opens it), and every
  shared item has **comments** (the **Chats** tab lists each board and each item with comments, newest first, with unread counts; an item's sheet has a *Comments* button that opens its thread there); members only, 500 characters, and **deleted automatically after 30 days** (shared
  flows and figures stay). Leaving removes what you shared and wrote. **Crew progress** (opt-in per group): *Show my progress to this
  group* lets members see your statuses and totals (never sessions, partners or notes), updated a few seconds after each
  change, and the group lists what you could train together with each member who shows theirs. Every figure and flow
  sheet then shows **In my groups**: who in your groups (among those who show their progress) has it, as base and as
  flyer, and in which group. **Check my groups when the app opens** (on after your first group, can be turned off):
  groups you were removed from or that were closed are dropped, and new board messages show as *New: n* on the group
  and a dot on the Chats tab (read-only, at most every 10 minutes). Needs the sync Worker
  with migrations 0003, 0004 and 0005 (see [server/README.md](server/README.md)).
- **Library**: figures and flows in one tab with one search and a type filter (*All · Figures · Transition · Flow ·
  Washing machine · Pops & whips · Community*), the category row when only figures are shown, and the status and level
  filters; a small glyph on each card says figure or flow. Old `#figures` and `#flows` links open it with the matching
  filter. One **+ New** asks figure, flow or figure from your photo; what the list is filtered to comes first and is
  filled in (e.g. *Pops & whips* starts a flow of that type, *Trios* a trio figure). Stored data, backups and sync are unchanged.
- **Settings** open from the gear in the header (the bottom bar has Library, Log, Progress, Friends, Chats).
- **Next from here** (a tree of figures, steps 1–2): every figure's sheet lists the figures your flows go to from it,
  each with its status and the flows that teach the move, and *+ Start a transition from here*; a **List · Tree**
  switch shows two moves deep (what your flows do after each next figure). In the flow editor the
  step picker lists first the figures your other flows go to from the last step (*After Star*), and a step that none of
  them reaches from the one before gets a note (*No known transition Star → Whale … add one in between?*), never a block.
- **Roadmap**: report a problem with the app, the rest of the tree of figures (hand-written next moves):
  see [docs/ROADMAP.md](docs/ROADMAP.md).
- **Easy to use**: a short welcome on first run (language, roles, how tracking works), **level chips** in the
  Library to hide Basic, Intermediate, Advanced or Expert, and level headings you tap to **fold** (both remembered on the device), a **list / grid** switch in
  the Library (grid cards show the photo, the YouTube frame if thumbnails are on, or a generated icon; remembered), a quick **+ Log** button, minute presets and *Same as last time* in the log, empty states that say what to do
  next, 44 px touch targets, visible focus rings and AA-contrast status colours in light and dark mode.
- **Search everywhere**: the Library (names, steps, #hashtags, descriptions, community authors), Log (partners,
  figures, notes, dates) and Friends; accent- and case-insensitive.
- **Your own photos**: add a photo from your gallery or camera to any figure or flow (also while creating or editing
  your own), or start from one (Library → *+ New* → *New figure from my photo*). Shrunk to 1280 px, kept on the phone, never
  uploaded. Uploading your own video files was removed on 2026-12-03: put the clip on YouTube (unlisted) or Instagram and
  use its link as the video. Clips saved before that still play from the phone and can be deleted.
- **Share links into the app**: on Android, Instagram, YouTube or any app → Share → AcroLog opens *Link received*:
  make it a new flow or figure (the link becomes its video), attach it to one you have, or keep it for later.
- **Log**: practice sessions with date, minutes, partners, what you practised, how it went and notes.
  "+ Practised today" on any figure adds it to today's session.
- **Progress**: sessions, hours, weekly streak, sessions per week, status per role, solid figures by level,
  "work on next" suggestions and your most frequent partners.
- **Instagram as a source**: every figure has a *Search #hashtag* button, and you can attach reel/post links.
  Once installed, Instagram → Share → **AcroLog** saves the link (Web Share Target); it waits in the Library until you attach it.
  Tracking parameters (`?igsh=`) are stripped. Previews load from Instagram only when you tap *Preview*.
- **Backup**: export / import a JSON file. Languages: English, Spanish, Basque (euskara). `node tools/check_i18n.mjs` checks that every language has every key.

## Run it

Serve the folder over HTTPS for installation (any static host, e.g. GitHub Pages), or locally:
`powershell -ExecutionPolicy Bypass -File tools/serve.ps1 -Port 8123` and open `http://localhost:8123/`.

## Layout

- `index.html`, `css/app.css`: app shell.
- `src/app.js` UI, `src/catalog.js` starter figures and flows, `src/stats.js` pure progress helpers, `src/dates.js` dates in the app language (Basque names when the browser lacks them),
  `src/store.js` on-device storage and backup (friends included), `src/i18n.js` + `src/lang/*.js` texts.
- `sw.js`, `manifest.webmanifest` (with `share_target`): offline and installation. Bump `VERSION` in `sw.js` when shell files change.
- `src/sync.js` + `src/config.js` optional sync client; `src/community.js` community flows client and
  `src/flowcheck.js` their validator (shared with the Worker); `server/` the sync Worker.
- `src/social.js` friend links (snapshot encode/decode/validate) and comparisons; `src/acropedia.js` library
  (generated by `tools/acropedia.ps1`).
- `src/media.js` video links and photo helpers; `src/photos.js` + `img/photos/` reference photos (generated by
  `tools/fetch_photos.ps1` from `tools/photos.json`). Credits and licences: [NOTICE.md](NOTICE.md).
- `tools/icons.ps1` regenerates the PNG icons; `tools/serve.ps1` is a local static server.
