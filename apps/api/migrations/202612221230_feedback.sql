CREATE TABLE feedback (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('idea', 'bug', 'question')),
  title      text NOT NULL,
  body       text NOT NULL DEFAULT '',
  public     boolean NOT NULL,
  status     text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'planned', 'doing', 'done')),
  reply      text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX feedback_user ON feedback (user_id, created_at);

CREATE TABLE feedback_votes (
  feedback_id bigint NOT NULL REFERENCES feedback ON DELETE CASCADE,
  user_id     bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  PRIMARY KEY (feedback_id, user_id)
);
