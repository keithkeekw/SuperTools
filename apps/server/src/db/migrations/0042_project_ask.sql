CREATE TABLE project_chunks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source TEXT NOT NULL
    CHECK (source IN ('project', 'task', 'milestone', 'note', 'attachment')),
  source_id TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  embedding BLOB NOT NULL,
  dimensions INTEGER NOT NULL,
  model TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_project_chunks_project_id
  ON project_chunks(project_id);
CREATE INDEX idx_project_chunks_project_model
  ON project_chunks(project_id, model);

CREATE TABLE project_ask_threads (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_project_ask_threads_project_id
  ON project_ask_threads(project_id, updated_at DESC);

CREATE TABLE project_ask_messages (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES project_ask_threads(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  steps_json TEXT NOT NULL DEFAULT '[]',
  sources_json TEXT NOT NULL DEFAULT '[]',
  suggestions_json TEXT NOT NULL DEFAULT '[]',
  provider TEXT,
  model TEXT,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_project_ask_messages_thread_id
  ON project_ask_messages(thread_id, created_at ASC);
