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
- **Group flows**: a flow can be published to a group instead of (or as well as) the public community; it reuses
  `src/flowcheck.js`. Members can update a group flow together (last write wins, with `updated` shown).
- **Comments**: on a group flow or figure, `POST /v1/groups/:id/comments` `{ target, text }`, max ~500 chars,
  cleaned like flow descriptions (control/bidi characters out, escaped on render). Listing is incremental
  (`?since=` cursor, like community flows). Authors can delete their own comments; admins can delete any.
  Rate limits per member and per network, like flows.
- **Privacy**: reading anything needs membership (Bearer key of a member). Nothing is public. Leaving the group or
  "Delete all my data" removes your memberships, snapshot copies and comments.
- **D1 tables** (migration 0003): `groups(id, secret_hash, name, created, owner)`,
  `group_members(group_id, member, name, role, joined)`, `group_items(group_id, id, kind, data, author, updated)`,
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
