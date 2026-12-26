# AcroLog sync server

Optional. Without it, friends share progress only through links. With it, each person can turn on
**Friends → Keep friends updated automatically**: the app uploads their snapshot a few seconds after each change and
downloads their friends' latest snapshots when it opens, comes back online, or Friends is opened.

It is a Cloudflare Worker with a D1 (SQLite) database, both free for this use: D1 allows 100,000 writes and
5 million reads a day. No accounts or emails: each phone makes a random id and a secret write key. A snapshot is the
same data the share link already carries (name, roles, statuses, totals, optionally the last 10 sessions), and can be
read only by someone who knows the id, which travels in the friend link. Turning sync off deletes it.

## Deploy (once, about 5 minutes)

You need a free Cloudflare account and Node.js. From this `server/` folder:

```powershell
npx wrangler login
```

```powershell
npx wrangler d1 create acrolog
```

Copy the `database_id` it prints into `wrangler.toml`, then:

```powershell
npx wrangler d1 execute acrolog --remote --file schema.sql
```

```powershell
npx wrangler deploy
```

`deploy` prints the address, e.g. `https://acrolog-sync.<your-subdomain>.workers.dev`. Put it in `src/config.js`
(`SYNC_URL`), bump `VERSION` in `sw.js`, and publish the app. Optionally set `ALLOWED_ORIGINS` in `wrangler.toml` to the
app's address (e.g. `https://araya906.github.io`) and deploy again.

A custom domain instead of `*.workers.dev` must also be added to `connect-src` in `index.html`.

## Test locally

```powershell
npx wrangler d1 execute acrolog --local --file schema.sql
```

```powershell
npx wrangler dev --port 8787 --local
```

## API

- `PUT /v1/snap/:id` with `Authorization: Bearer <key>` and the snapshot JSON (max 64 KB, at most one write per 10 s).
  The first write stores `sha256(id:key)`; later writes and deletes need the same key.
- `GET /v1/snaps?ids=a,b,c` returns `{ snaps: { id: snapshot } }` for the ids that exist (max 100).
- `DELETE /v1/snap/:id` with the same key.
- `GET /` returns `{ ok: true }`.
- Community flows: see below.

## Community flows (added 2026-11)

People can publish a flow they made so that every AcroLog can download it (Flows → **Community**). Same Worker,
same D1 database, three new tables (`flows`, `flow_reports`, `limits`). Code: `flows.js`, which bundles the app's own
validator `../src/flowcheck.js` (and `../src/catalog.js`, so a flow's steps can only be built-in figure ids:
**deploy the Worker again whenever built-in figures are added**).

- Publishing, updating and unpublishing need the same secret key as sync (`Authorization: Bearer <key>`); the author
  is `sha256(key)` cut to 32 hex chars and is never returned by the API. Only that key can change or delete a flow.
- Limits: 4 KB per flow (name 60, description 600, 30 steps), video links only https YouTube/Instagram; 50 live flows per
  author; one write per author every 15 s; 60 writes and 20 reports a day per author/reporter and per network.
- Reports: a flow is hidden automatically once `REPORT_LIMIT` (default 3) different networks reported it.
  Moderation uses the `MOD_KEY` secret; without it the moderation routes don't exist.

### Deploy it (owner, once)

From this `server/` folder (already logged in to Cloudflare):

```powershell
npx wrangler d1 execute acrolog --remote --file migrations/0002_community_flows.sql
```

```powershell
npx wrangler secret put MOD_KEY
```

(paste a long random value, e.g. from `[Convert]::ToBase64String((1..32 | % { Get-Random -Max 256 }))`, and keep it)

```powershell
npx wrangler deploy
```

Check it: `GET https://acrolog-sync.vespacontrol.workers.dev/v1/flows?since=0` should return `{"flows":[],...}`.
The migration only creates tables (`IF NOT EXISTS`); it does not touch `snaps`.

### Moderate

```powershell
$h = @{ Authorization = "Bearer <MOD_KEY>" }
Invoke-RestMethod "https://acrolog-sync.vespacontrol.workers.dev/v1/mod/flows?state=hidden" -Headers $h
```

```powershell
Invoke-RestMethod "https://acrolog-sync.vespacontrol.workers.dev/v1/mod/flows/<id>" -Method Post -Headers $h -ContentType "application/json" -Body '{"action":"show"}'
```

`action` is `show` (back to live, reports cleared), `hide` or `delete`. `?state=live` lists live flows by report count.

### Test locally

```powershell
npx wrangler d1 execute acrolog --local --file schema.sql
```

```powershell
npx wrangler dev --local --port 8787 --var ALLOWED_ORIGINS:http://localhost:8124 --var MOD_KEY:local-moderator-key-123456789 --var REPORT_LIMIT:2 --var MIN_WRITE_MS:1500
```

```powershell
node --test test/flows.test.mjs
```

To try the app against it, serve the app on port 8124 and run `localStorage.setItem("al.syncUrl", '"http://127.0.0.1:8787"')`
in the browser console (local addresses only; see `src/sync.js`), then reload. The page's CSP (`connect-src` in
`index.html`) only allows `https://*.workers.dev`, so the browser blocks `http://127.0.0.1:8787` unless the test
browser bypasses CSP (e.g. Playwright `browser.newContext({ bypassCSP: true })`). Don't widen the CSP for this.

### Community API

- `GET /v1/flows?since=<ms>&after=<id>` → `{ flows, next }`: flows changed after the cursor, 200 per page. Hidden or
  deleted flows come as `{ id, gone: true, updated }` (only when `since` > 0).
- `POST /v1/flows` (create) / `PUT /v1/flows/:id` (update) with the flow JSON: `name`, `desc`, `type`
  (`transition|flow|washing|pop`), `level` (1–4), `steps` (built-in figure ids), `video`, `tag`, `by`, `lang`.
  A figure (since 2026-11-29) is the same endpoint with `kind: "fig"` and `cat` (`lbase|standing|therapeutic|trio`)
  instead of `type`/`steps`. It is stored in the same `flows` table (no migration). Apps from before skip figures.
- `DELETE /v1/flows/:id` (author), `POST /v1/flows/:id/report` with `{ reason }`.
- `GET /v1/mod/flows?state=hidden|live|deleted`, `POST /v1/mod/flows/:id` with `{ action }` (moderator).

## Groups (added 2026-12, step 1)

Practice crews: create a group, invite with a link, see the members, share flows and figures only with them, leave. Code: `groups.js` and the shared validator
`../src/groupcheck.js`. Three new tables (`groups`, `group_members`, `group_items`), nothing public: every route needs the Bearer key,
and reading a group needs membership.

- Creating returns the group id and a random invite secret once; only `sha256(secret)` is stored. The invite link is
  `https://araya906.github.io/acrolog/#join=<id>.<secret>`. Anyone with it can join.
- Members are stored by sync id, which is never returned; others see a per-group handle (`sha256(group:member)`, 16 hex).
- Limits: group name 60, member name 40, 100 members a group, 20 groups created and 50 joined per person; 30 group
  writes a day per person and 300 per network.
- The owner leaving deletes the group and all memberships. *Delete all my data* in the app leaves every group.

### Deploy it (owner, once)

From this `server/` folder:

```powershell
npx wrangler d1 execute acrolog --remote --file migrations/0003_groups.sql
```

```powershell
npx wrangler deploy
```

The migration only creates tables (`IF NOT EXISTS`). Until it runs, the app's Groups card shows a server error when used.

### Test locally

As for community flows, plus `npx wrangler d1 execute acrolog --local --file migrations/0003_groups.sql`, then
`node --test test/groups.test.mjs`.

### Groups API

- `GET /v1/groups` → `{ groups: [{ id, name, role, count }] }` (the groups you are in).
- `POST /v1/groups` with `{ name, member }` → `{ id, secret, created }`.
- `GET /v1/groups/:id` → `{ id, name, created, role, members: [{ handle, name, role, joined, me }] }` (members only).
- `POST /v1/groups/:id/members` with `{ secret, name }` → `{ ok, group }` (join, or change your name in it).
- `DELETE /v1/groups/:id/members/me` → `{ ok, closed }` (`closed: true` when the owner left and the group was deleted).
- `DELETE /v1/groups/:id/members/:handle` → `{ ok }` (owner only, added 2026-12-20): removes that member with the same
  clean-up as leaving (their items, messages and progress in the group). They can rejoin with the invite link until the
  owner makes a new one.
- `POST /v1/groups/:id/secret` → `{ ok, secret }` (owner only, added 2026-12-20): a new invite secret, returned once;
  old links stop working, members stay. `GET /v1/groups/:id` also returns `invite`, the first 8 hex chars of
  `sha256(secret)`, so members' apps know when their saved link is old. No migration: deploy the Worker again.
- `GET /v1/groups/:id/items` → `{ items: [{ id, ...flow, mine, created, updated }] }` (members only, max 200).
- `POST /v1/groups/:id/items` with a flow or figure (same JSON and limits as community flows) → `{ id, updated }`.
- `PUT /v1/groups/:id/items/:item` (who shared it) / `DELETE /v1/groups/:id/items/:item` (who shared it, or the owner).
- Group items are not in `/v1/flows`. `POST`/`PUT /v1/flows` answers `403 group_only` when the flow matches (kind, name,
  steps or category, video) a group item shared by someone else. Leaving a group removes your items; closing removes all.

## Group messages (added 2026-12, step 3)

A board per group and comments on items shared in it (`group_messages`, migration 0004). Members only, 500 characters,
cleaned like flow descriptions; authors and the organiser can delete. **Messages are deleted 30 days after they were
written**: on every messages call of that group, and for all groups once a day by the cron trigger in `wrangler.toml`
(`[triggers] crons`, handled by `scheduled` in `worker.js`). Shared flows and figures are not touched. Leaving removes
your messages; stopping sharing an item removes its comments; closing the group removes everything.

- `GET /v1/groups/:id/messages?target=` → `{ messages: [{ id, target, text, name, mine, created }], more, ttl }` (last 100,
  oldest first; `target` empty = board, or an item id = its comments). `more: true` when older ones remain (added
  2026-12-22, roadmap §4): `&before=<created>-<id>` (of the oldest message you have) lists the ones just before it, and
  `&limit=1…100` asks for fewer per page. A bad `before` → `400 bad_before`. No migration; until this Worker is deployed
  the app simply shows no *Show older messages* button.
- `GET /v1/groups/:id/threads` → `{ threads: [{ target, last, others, count }] }` (added 2026-12-25, roadmap §5b): the
  shared items of the group that have comments, newest first, at most 50. `last` is the newest comment (same fields as
  in `messages`), `others` the times of the newest 50 comments written by others (the app counts the unread ones
  against the time you last opened that thread, kept on the phone) and `count` how many comments it has. Members
  only, read-only. No migration; until this Worker is deployed the Chats tab simply lists only the boards.
  Test: `node --test test/threads.test.mjs`.
- `POST /v1/groups/:id/messages` with `{ target, text }` → `{ id, created }` (200 a day per member, one a second).
- `DELETE /v1/groups/:id/messages/:msg` (who wrote it, or the organiser).

Deploy (owner, once), from this `server/` folder:

```powershell
npx wrangler d1 execute acrolog --remote --file migrations/0004_group_messages.sql
```

```powershell
npx wrangler deploy
```

`deploy` also registers the daily cron (Cloudflare dashboard → the Worker → Settings → Triggers shows it). Test locally:
apply 0004 with `--local`, start `wrangler dev` as above (add `--test-scheduled` to fire the cron with
`curl "http://127.0.0.1:8787/__scheduled?cron=17+3+*+*+*"`), then `node --test test/messages.test.mjs`.

## Shared progress in groups (added 2026-12-18, roadmap §1)

Each member chooses per group whether the crew sees their progress (*Show my progress to this group*). Two tables
(migration 0005): `group_progress` (who shows it where) and `member_snaps` (one snapshot per member). The snapshot is
the friend-link one (`src/social.js`) **without the sync id and recent sessions**: the app leaves them out and the
server drops them again (`groupSnap` in `../src/groupcheck.js`). Members only; others see the per-group handle.
One upload updates every group where you show it, at most one every 10 s. Turning it off, leaving or closing the group
removes the row, and the snapshot is deleted when no group shows it any more.

- `PUT /v1/groups/:id/progress` with the snapshot → `{ ok }` (turn it on for this group and store the snapshot).
- `DELETE /v1/groups/:id/progress` → `{ ok }` (turn it off).
- `GET /v1/groups/:id/progress` → `{ progress: [{ handle, name, me, snap, updated }] }` (members who show theirs).
- `PUT /v1/groups/progress` with the snapshot → `{ ok, groups }`, or `409 not_sharing` when you show it nowhere.

Deploy (owner, once), from this `server/` folder:

```powershell
npx wrangler d1 execute acrolog --remote --file migrations/0005_group_progress.sql
```

```powershell
npx wrangler deploy
```

Until then the app's switch says the server needs updating and nothing else changes. Test locally: apply 0005 with
`--local`, start `wrangler dev` as above, then `node --test test/progress.test.mjs` (takes about 40 s: it waits out
the 10 s upload limit three times).
