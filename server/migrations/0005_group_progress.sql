-- AcroLog groups: shared progress (roadmap §1). Members choose per group whether the crew sees their progress.
-- Safe to run more than once. Apply: npx wrangler d1 execute acrolog --remote --file migrations/0005_group_progress.sql

-- Who shares their progress with which group. Leaving the group or turning it off removes the row.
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
