CREATE TABLE ai_chat_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  provider TEXT NOT NULL DEFAULT 'deepseek'
    CHECK (provider IN ('deepseek', 'openai_compatible')),
  openai_base_url TEXT NOT NULL DEFAULT 'https://api.openai.com/v1',
  openai_api_key TEXT,
  openai_chat_model TEXT NOT NULL DEFAULT 'gpt-4o-mini',
  updated_at TEXT NOT NULL
) STRICT;
