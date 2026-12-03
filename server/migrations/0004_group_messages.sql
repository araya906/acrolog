-- AcroLog group messages: a board per group and comments on items shared in it. Safe to run more than once.
-- Messages are deleted 30 days after they were written (on every read/write of the group, and daily by the cron
-- trigger in wrangler.toml). Apply: npx wrangler d1 execute acrolog --remote --file migrations/0004_group_messages.sql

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
