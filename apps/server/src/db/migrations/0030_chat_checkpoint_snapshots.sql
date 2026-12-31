CREATE TABLE chat_checkpoints_new (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  label TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

INSERT INTO chat_checkpoints_new (
  id, thread_id, message_id, label, snapshot_json, created_at
)
SELECT id, thread_id, message_id, label, '[]', created_at
FROM chat_checkpoints;

DROP TABLE chat_checkpoints;

ALTER TABLE chat_checkpoints_new RENAME TO chat_checkpoints;

CREATE INDEX idx_chat_checkpoints_thread_id
  ON chat_checkpoints(thread_id, created_at);

CREATE TABLE chat_attachments_new (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  message_id TEXT REFERENCES chat_messages(id) ON DELETE SET NULL,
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

INSERT INTO chat_attachments_new (
  id, thread_id, message_id, kind, vault_file_id, name, mime_type, size,
  data, extracted_text, extract_status, extract_error, created_at
)
SELECT
  id, thread_id, message_id, kind, vault_file_id, name, mime_type, size,
  data, extracted_text, extract_status, extract_error, created_at
FROM chat_attachments;

DROP TABLE chat_attachments;

ALTER TABLE chat_attachments_new RENAME TO chat_attachments;

CREATE INDEX idx_chat_attachments_thread_id ON chat_attachments(thread_id);
CREATE INDEX idx_chat_attachments_message_id ON chat_attachments(message_id);
