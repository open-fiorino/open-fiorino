-- What the newest "Plan na …" of a household changed, so "Cofnij" can put it back.
CREATE TABLE envelope_next_undo (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  household_id bigint NOT NULL UNIQUE REFERENCES households ON DELETE CASCADE,
  month        date NOT NULL CHECK (extract(day FROM month) = 1),
  changes      jsonb NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
