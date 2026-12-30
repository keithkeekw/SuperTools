CREATE TABLE bookmark_types (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX idx_bookmark_types_name_lower ON bookmark_types(lower(name));

INSERT INTO bookmark_types (id, name, created_at, updated_at) VALUES
  ('bookmark-type-tool', 'Internal Tool', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('bookmark-type-confluence', 'Confluence', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('bookmark-type-website', 'Website', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

CREATE TABLE bookmark_tags_backup (
  bookmark_id TEXT NOT NULL,
  tag TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bookmark_id, tag)
) STRICT;

INSERT INTO bookmark_tags_backup (bookmark_id, tag, position)
SELECT bookmark_id, tag, position FROM bookmark_tags;

DROP TABLE bookmark_tags;

CREATE TABLE bookmarks_new (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  url_key TEXT NOT NULL,
  type_id TEXT NOT NULL REFERENCES bookmark_types(id) ON DELETE RESTRICT,
  category_id TEXT NOT NULL REFERENCES bookmark_categories(id) ON DELETE RESTRICT,
  favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

INSERT INTO bookmarks_new (
  id, title, url, url_key, type_id, category_id, favorite, created_at, updated_at
)
SELECT
  id,
  title,
  url,
  url_key,
  CASE type
    WHEN 'tool' THEN 'bookmark-type-tool'
    WHEN 'confluence' THEN 'bookmark-type-confluence'
    ELSE 'bookmark-type-website'
  END,
  category_id,
  favorite,
  created_at,
  updated_at
FROM bookmarks;

DROP TABLE bookmarks;

ALTER TABLE bookmarks_new RENAME TO bookmarks;

CREATE UNIQUE INDEX idx_bookmarks_url_key ON bookmarks(url_key);
CREATE INDEX idx_bookmarks_type_id ON bookmarks(type_id);
CREATE INDEX idx_bookmarks_category_id ON bookmarks(category_id);

CREATE TABLE bookmark_tags (
  bookmark_id TEXT NOT NULL REFERENCES bookmarks(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bookmark_id, tag)
) STRICT;

INSERT INTO bookmark_tags (bookmark_id, tag, position)
SELECT bookmark_id, tag, position FROM bookmark_tags_backup;

DROP TABLE bookmark_tags_backup;

CREATE INDEX idx_bookmark_tags_bookmark_id ON bookmark_tags(bookmark_id);
