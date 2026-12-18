CREATE TABLE envelopes (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  name       text NOT NULL,
  grp        text NOT NULL CHECK (grp IN ('fixed', 'daily', 'seasonal')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);

CREATE TABLE envelope_categories (
  category_id bigint PRIMARY KEY REFERENCES categories ON DELETE CASCADE,
  envelope_id bigint NOT NULL REFERENCES envelopes ON DELETE CASCADE
);
CREATE INDEX envelope_categories_envelope ON envelope_categories (envelope_id);

CREATE TABLE envelope_plans (
  envelope_id bigint NOT NULL REFERENCES envelopes ON DELETE CASCADE,
  month       date NOT NULL CHECK (extract(day FROM month) = 1),
  amount      numeric(14, 2) NOT NULL CHECK (amount >= 0),
  PRIMARY KEY (envelope_id, month)
);
