-- AcroLog sync: one row per person (latest snapshot only). Community flows: see the tables below (also in migrations/0002_community_flows.sql).
CREATE TABLE IF NOT EXISTS snaps (
  id TEXT PRIMARY KEY,       -- sync id = first 32 hex chars of sha256(key)
  key_hash TEXT NOT NULL,    -- full sha256(key); the key itself never leaves the phone except as a Bearer token
  data TEXT NOT NULL,        -- the snapshot JSON (same content as a share link)
  at TEXT NOT NULL,          -- snapshot time (ISO)
  updated INTEGER NOT NULL   -- server time of the last write (ms)
);

CREATE TABLE IF NOT EXISTS flows (
  id TEXT PRIMARY KEY,                 -- "c" + 15 hex chars, made by the server
  author TEXT NOT NULL,                -- sync id of the author = first 32 hex chars of sha256(key); never returned by the API
  data TEXT NOT NULL,                  -- the validated flow JSON (name, desc, type, level, steps, video, tag, by, lang); "{}" once gone
  state TEXT NOT NULL DEFAULT 'live',  -- live | hidden (reports or moderator) | deleted (author or moderator)
  reports INTEGER NOT NULL DEFAULT 0,  -- distinct reporters (by network) since the last moderator review
  created INTEGER NOT NULL,            -- server time (ms)
  updated INTEGER NOT NULL             -- server time (ms) of the last change, including hide/delete (clients sync on it)
);
CREATE INDEX IF NOT EXISTS flows_updated ON flows (updated, id);
CREATE INDEX IF NOT EXISTS flows_author ON flows (author);

-- One row per reporter and flow. ip = sha256(day + client IP) so one person with many keys counts once a day.
CREATE TABLE IF NOT EXISTS flow_reports (
  flow_id TEXT NOT NULL,
  reporter TEXT NOT NULL,              -- reporter's sync id
  ip TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  PRIMARY KEY (flow_id, reporter)
);

-- Rate limits. who = an author/reporter sync id, or "ip:" + sha256(day + client IP). Rows reset each UTC day.
CREATE TABLE IF NOT EXISTS limits (
  who TEXT NOT NULL,
  kind TEXT NOT NULL,                  -- write | report
  day TEXT NOT NULL,                   -- YYYY-MM-DD (UTC)
  n INTEGER NOT NULL DEFAULT 0,
  last INTEGER NOT NULL DEFAULT 0,     -- ms of the last counted action
  PRIMARY KEY (who, kind)
);

-- Groups (also in migrations/0003_groups.sql).
CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,                 -- "g" + 15 hex chars, made by the server
  secret_hash TEXT NOT NULL,           -- sha256(invite secret); the secret itself is only in the invite link
  name TEXT NOT NULL,
  owner TEXT NOT NULL,                 -- sync id of the creator (first 32 hex chars of sha256(key)); never returned
  created INTEGER NOT NULL             -- server time (ms)
);
CREATE INDEX IF NOT EXISTS groups_owner ON groups (owner);

CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL,
  member TEXT NOT NULL,                -- sync id; never returned (others see handle = sha256(group_id:member) cut to 16 hex)
  name TEXT NOT NULL,                  -- the name the member chose for this group
  role TEXT NOT NULL DEFAULT 'member', -- owner | member
  joined INTEGER NOT NULL,
  PRIMARY KEY (group_id, member)
);
CREATE INDEX IF NOT EXISTS group_members_member ON group_members (member);

-- Flows and figures shared only inside a group (same validated JSON as community flows). Members only.
CREATE TABLE IF NOT EXISTS group_items (
  group_id TEXT NOT NULL,
  id TEXT NOT NULL,                    -- "c" + 15 hex chars, made by the server
  author TEXT NOT NULL,                -- sync id of who shared it; never returned (the API says "mine" instead)
  data TEXT NOT NULL,                  -- the validated flow or figure JSON
  fp TEXT NOT NULL,                    -- fingerprint (src/groupcheck.js): community publishing refuses a match by someone else
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  PRIMARY KEY (group_id, id)
);
CREATE INDEX IF NOT EXISTS group_items_fp ON group_items (fp);
CREATE INDEX IF NOT EXISTS group_items_author ON group_items (author);

-- Group messages (also in migrations/0004_group_messages.sql).
CREATE TABLE IF NOT EXISTS group_messages (
  group_id TEXT NOT NULL,
  id TEXT NOT NULL,                    -- "m" + 15 hex chars, made by the server
  target TEXT NOT NULL DEFAULT '',     -- '' = the group board; else the id of an item shared in the group (comments)
  author TEXT NOT NULL,                -- sync id; never returned (the API says "mine" and gives the member's group name)
  text TEXT NOT NULL,                  -- at most 500 characters, cleaned like flow descriptions
  created INTEGER NOT NULL,
  PRIMARY KEY (group_id, id)
);
CREATE INDEX IF NOT EXISTS group_messages_target ON group_messages (group_id, target, created);
CREATE INDEX IF NOT EXISTS group_messages_created ON group_messages (created);

-- Shared progress in groups (also in migrations/0005_group_progress.sql).
CREATE TABLE IF NOT EXISTS group_progress (
  group_id TEXT NOT NULL,
  member TEXT NOT NULL,                -- sync id; never returned (others see the per-group handle)
  since INTEGER NOT NULL,
  PRIMARY KEY (group_id, member)
);
CREATE INDEX IF NOT EXISTS group_progress_member ON group_progress (member);

-- One progress snapshot per member, shown only in the groups they share it with. Statuses and totals only: the
-- server drops the sync id and recent sessions. Deleted once the member shares it with no group.
CREATE TABLE IF NOT EXISTS member_snaps (
  member TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated INTEGER NOT NULL
);
