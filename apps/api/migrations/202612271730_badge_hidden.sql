-- Signs of rules and streaks a person hid with "x" on the screens they stand on; the rule still counts for the crest.
CREATE TABLE badge_hidden (
  user_id    bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  sign       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, sign)
);
