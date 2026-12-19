-- Answers to requests that add something, kept for a day under a key the page made. The same request sent again
-- (a lost answer, a second click) gets the first answer instead of adding the thing twice.
CREATE TABLE request_answers (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  key text NOT NULL,
  -- Null while the first request is still being served.
  answer jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
CREATE INDEX request_answers_created ON request_answers (created_at);
