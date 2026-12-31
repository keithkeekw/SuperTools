CREATE TABLE chat_threads (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  web_enabled INTEGER NOT NULL DEFAULT 0 CHECK (web_enabled IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE chat_messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  kind TEXT NOT NULL DEFAULT 'message' CHECK (kind IN ('message', 'plan')),
  content TEXT NOT NULL DEFAULT '',
  reasoning TEXT,
  status TEXT NOT NULL DEFAULT 'complete'
    CHECK (status IN ('streaming', 'complete', 'error', 'stopped')),
  error TEXT,
  plan_status TEXT CHECK (plan_status IN ('pending', 'approved')),
  trace_json TEXT NOT NULL DEFAULT '[]',
  tools_json TEXT NOT NULL DEFAULT '[]',
  sources_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_chat_messages_thread_id ON chat_messages(thread_id, created_at);

CREATE TABLE chat_checkpoints (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_chat_checkpoints_thread_id
  ON chat_checkpoints(thread_id, created_at);

CREATE TABLE chat_attachments (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  message_id TEXT REFERENCES chat_messages(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('vault', 'upload')),
  vault_file_id TEXT,
  name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB,
  extracted_text TEXT,
  extract_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (extract_status IN ('pending', 'extracted', 'empty', 'unsupported', 'failed')),
  extract_error TEXT,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_chat_attachments_thread_id ON chat_attachments(thread_id);
CREATE INDEX idx_chat_attachments_message_id ON chat_attachments(message_id);
