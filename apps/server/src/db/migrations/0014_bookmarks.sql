CREATE TABLE bookmark_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX idx_bookmark_categories_name_lower ON bookmark_categories(lower(name));

CREATE TABLE bookmarks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  url_key TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('tool', 'confluence', 'website')),
  category_id TEXT NOT NULL REFERENCES bookmark_categories(id) ON DELETE RESTRICT,
  favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE UNIQUE INDEX idx_bookmarks_url_key ON bookmarks(url_key);
CREATE INDEX idx_bookmarks_category_id ON bookmarks(category_id);

CREATE TABLE bookmark_tags (
  bookmark_id TEXT NOT NULL REFERENCES bookmarks(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bookmark_id, tag)
) STRICT;

CREATE INDEX idx_bookmark_tags_bookmark_id ON bookmark_tags(bookmark_id);

INSERT INTO bookmark_categories (id, name, created_at, updated_at) VALUES
  ('bookmark-category-general', 'General', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
