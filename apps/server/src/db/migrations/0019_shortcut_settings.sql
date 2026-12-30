CREATE TABLE shortcut_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  sidebar TEXT NOT NULL,
  theme TEXT NOT NULL,
  command_menu TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
