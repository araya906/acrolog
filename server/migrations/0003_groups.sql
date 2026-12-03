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
