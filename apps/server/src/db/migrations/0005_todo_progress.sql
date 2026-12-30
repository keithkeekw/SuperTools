ALTER TABLE todos
ADD COLUMN progress TEXT NOT NULL DEFAULT 'open'
CHECK (progress IN ('open', 'in_progress', 'pending', 'on_hold'));
