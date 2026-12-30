ALTER TABLE employee_notes
  ADD COLUMN status TEXT NOT NULL DEFAULT 'backlog'
    CHECK (status IN ('backlog', 'ongoing', 'pending', 'completed'));
