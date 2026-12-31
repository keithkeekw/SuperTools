CREATE TABLE web_search_settings_new (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  provider TEXT NOT NULL DEFAULT 'tavily'
    CHECK (provider IN ('tavily', 'firecrawl')),
  base_url TEXT NOT NULL DEFAULT 'https://api.tavily.com',
  api_key TEXT,
  updated_at TEXT NOT NULL
) STRICT;

INSERT INTO web_search_settings_new (id, provider, base_url, api_key, updated_at)
SELECT id, provider, base_url, api_key, updated_at FROM web_search_settings;

DROP TABLE web_search_settings;

ALTER TABLE web_search_settings_new RENAME TO web_search_settings;
