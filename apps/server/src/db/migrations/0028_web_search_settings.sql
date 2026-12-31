CREATE TABLE web_search_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  provider TEXT NOT NULL DEFAULT 'tavily' CHECK (provider IN ('tavily')),
  base_url TEXT NOT NULL DEFAULT 'https://api.tavily.com',
  api_key TEXT,
  updated_at TEXT NOT NULL
) STRICT;
