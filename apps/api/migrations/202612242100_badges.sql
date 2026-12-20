-- Badges, streaks and points. What is earned stays, also when the data it came from is changed or removed.
CREATE TABLE badge_awards (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  household_id bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  -- Whose it is; null: the whole home's.
  user_id      bigint REFERENCES users ON DELETE CASCADE,
  badge        text NOT NULL,
  level        smallint NOT NULL DEFAULT 1,
  -- The day in the data; `created_at` is when the app noticed.
  earned_on    date NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  -- People who get points for it: of a home badge those who lived there when it was noticed.
  members      bigint[] NOT NULL,
  UNIQUE NULLS NOT DISTINCT (household_id, user_id, badge, level)
);
CREATE INDEX badge_awards_user ON badge_awards (user_id);

-- Finished months with a habit; the months between them without one are the gaps.
CREATE TABLE badge_months (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  household_id bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  user_id      bigint REFERENCES users ON DELETE CASCADE,
  streak       text NOT NULL,
  month        date NOT NULL,
  members      bigint[] NOT NULL,
  UNIQUE NULLS NOT DISTINCT (household_id, user_id, streak, month)
);

-- What a person did in the app that no other table says: opened a summary, made a copy of the data.
CREATE TABLE badge_deeds (
  household_id bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  user_id      bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  deed         text NOT NULL,
  key          text NOT NULL DEFAULT '',
  done_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, deed, key)
);

-- `off`: the person wants none of it. `streaks`: those switched on by choice. `seen_at`: when they last heard of new ones.
CREATE TABLE badge_prefs (
  user_id bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  off     boolean NOT NULL DEFAULT false,
  streaks text[] NOT NULL DEFAULT '{}',
  seen_at timestamptz
);

-- When the badges of a home were last worked out, and when something in it last changed.
ALTER TABLE households ADD COLUMN badges_at timestamptz, ADD COLUMN changed_at timestamptz;

-- Who put the money in and who made the jar; not known of the earlier ones.
ALTER TABLE jar_deposits ADD COLUMN user_id bigint REFERENCES users ON DELETE SET NULL;
ALTER TABLE jars ADD COLUMN created_by bigint REFERENCES users ON DELETE SET NULL;
