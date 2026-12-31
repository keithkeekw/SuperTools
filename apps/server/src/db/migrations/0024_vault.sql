CREATE TABLE vault_folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id TEXT REFERENCES vault_folders(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX idx_vault_folders_parent_name_lower
  ON vault_folders(COALESCE(parent_id, ''), lower(name));
CREATE INDEX idx_vault_folders_parent_id ON vault_folders(parent_id);

CREATE TABLE vault_files (
  id TEXT PRIMARY KEY,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  extension TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  last_modified_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  folder_id TEXT REFERENCES vault_folders(id) ON DELETE SET NULL
) STRICT;

CREATE INDEX idx_vault_files_folder_id ON vault_files(folder_id);
CREATE INDEX idx_vault_files_created_at ON vault_files(created_at);

CREATE TABLE vault_tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX idx_vault_tags_name_lower ON vault_tags(lower(name));

CREATE TABLE vault_file_tags (
  file_id TEXT NOT NULL REFERENCES vault_files(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES vault_tags(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (file_id, tag_id)
) STRICT;

CREATE INDEX idx_vault_file_tags_tag_id ON vault_file_tags(tag_id);
