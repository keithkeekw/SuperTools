ALTER TABLE projects
  ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1));

ALTER TABLE projects
  ADD COLUMN archived_at TEXT;
