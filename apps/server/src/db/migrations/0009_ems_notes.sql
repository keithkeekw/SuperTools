CREATE TABLE note_types (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX idx_note_types_name_lower ON note_types(lower(name));

CREATE TABLE employee_notes (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  note_type_id TEXT NOT NULL REFERENCES note_types(id) ON DELETE RESTRICT,
  note_date TEXT NOT NULL,
  title TEXT,
  body TEXT NOT NULL,
  sentiment TEXT NOT NULL CHECK (sentiment IN ('positive', 'neutral', 'negative')),
  embedding_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (embedding_status IN ('pending', 'embedded', 'failed')),
  embedding_error TEXT,
  embedding_model TEXT,
  embedded_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_employee_notes_employee_id ON employee_notes(employee_id);
CREATE INDEX idx_employee_notes_note_type_id ON employee_notes(note_type_id);
CREATE INDEX idx_employee_notes_note_date ON employee_notes(note_date);

CREATE TABLE note_attachments (
  id TEXT PRIMARY KEY,
  note_id TEXT NOT NULL REFERENCES employee_notes(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  extract_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (extract_status IN ('pending', 'extracted', 'empty', 'unsupported', 'failed')),
  extracted_text TEXT,
  extract_error TEXT,
  embedding_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (embedding_status IN ('pending', 'embedded', 'failed', 'skipped')),
  embedding_error TEXT,
  embedding_model TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_note_attachments_note_id ON note_attachments(note_id);

CREATE TABLE note_chunks (
  id TEXT PRIMARY KEY,
  note_id TEXT NOT NULL REFERENCES employee_notes(id) ON DELETE CASCADE,
  attachment_id TEXT REFERENCES note_attachments(id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK (source IN ('note', 'attachment')),
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  embedding BLOB NOT NULL,
  dimensions INTEGER NOT NULL,
  model TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_note_chunks_note_id ON note_chunks(note_id);
CREATE INDEX idx_note_chunks_attachment_id ON note_chunks(attachment_id);

INSERT INTO note_types (id, name, created_at, updated_at) VALUES
  ('note-type-milestone', 'Milestone', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('note-type-ticket-review', 'Ticket Review', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('note-type-feedback', 'Feedback', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('note-type-performance', 'Performance', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
