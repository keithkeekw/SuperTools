ALTER TABLE project_tasks
  ADD COLUMN status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'ongoing', 'on_hold', 'pending', 'completed'));
