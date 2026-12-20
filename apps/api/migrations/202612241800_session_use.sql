-- When a session was last used, saved at most once an hour; one unused for long ends by itself.
ALTER TABLE sessions ADD COLUMN used_at timestamptz NOT NULL DEFAULT now();
