CREATE TABLE world_clocks (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  time_zone TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX idx_world_clocks_position ON world_clocks(position);

INSERT INTO world_clocks (id, label, time_zone, position, created_at, updated_at) VALUES
  ('world-clock-pst', 'PST', 'America/Los_Angeles', 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('world-clock-est', 'EST', 'America/New_York', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('world-clock-gmt', 'GMT', 'Europe/London', 2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('world-clock-gmt8', 'GMT+8', 'Asia/Singapore', 3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
