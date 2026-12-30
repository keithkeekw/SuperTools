CREATE TABLE login_background (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  mime_type TEXT NOT NULL,
  data BLOB NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
