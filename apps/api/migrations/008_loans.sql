CREATE TABLE loans (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  name       text NOT NULL,
  bank       text NOT NULL DEFAULT '',
  amount     numeric(14, 2) NOT NULL CHECK (amount > 0),
  first_due  date NOT NULL,
  months     integer NOT NULL CHECK (months BETWEEN 1 AND 600),
  rate       numeric(7, 4) NOT NULL CHECK (rate >= 0),
  kind       text NOT NULL CHECK (kind IN ('equal', 'decreasing')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX loans_user ON loans (user_id);

CREATE TABLE loan_events (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  loan_id    bigint NOT NULL REFERENCES loans ON DELETE CASCADE,
  type       text NOT NULL CHECK (type IN ('overpayment', 'rate')),
  date       date NOT NULL,
  amount     numeric(14, 2) CHECK (amount > 0),
  rate       numeric(7, 4) CHECK (rate >= 0),
  effect     text CHECK (effect IN ('shorter', 'lower')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((type = 'overpayment' AND amount IS NOT NULL AND effect IS NOT NULL) OR (type = 'rate' AND rate IS NOT NULL))
);
CREATE INDEX loan_events_loan ON loan_events (loan_id, date);
