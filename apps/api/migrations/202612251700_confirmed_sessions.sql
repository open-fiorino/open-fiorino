-- When the person last proved in this session that it is them; sensitive actions ask again after a while.
ALTER TABLE sessions ADD COLUMN confirmed_at timestamptz;
