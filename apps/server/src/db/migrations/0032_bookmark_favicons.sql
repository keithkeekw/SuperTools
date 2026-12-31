CREATE TABLE bookmark_favicons (
  origin TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('ok', 'missing')),
  mime_type TEXT,
  data BLOB,
  fetched_at TEXT NOT NULL
) STRICT;
