ALTER TABLE projects
  ADD COLUMN start_date TEXT NOT NULL DEFAULT '';

UPDATE projects
SET start_date = due_date
WHERE start_date = '';
