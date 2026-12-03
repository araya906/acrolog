-- AcroLog groups (practice crews), step 1: create, join with an invite link, list members, leave. Safe to run more than once.
-- Apply: npx wrangler d1 execute acrolog --remote --file migrations/0003_groups.sql   (see server/README.md)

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
