CREATE TABLE deepseek_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  base_url TEXT NOT NULL,
  api_key TEXT,
  model TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
