ALTER TABLE bookmarks
  ADD COLUMN login_type TEXT NOT NULL DEFAULT 'normal_login'
  CHECK (login_type IN ('ms_sso', 'freeipa', 'normal_login'));
