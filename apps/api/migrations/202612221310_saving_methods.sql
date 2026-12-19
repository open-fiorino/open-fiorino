-- The household's saving method: one budget (envelopes or 50/30/20) and any add-ons.
CREATE TABLE saving_methods (
  household_id      bigint PRIMARY KEY REFERENCES households ON DELETE CASCADE,
  budget            text NOT NULL DEFAULT 'envelopes' CHECK (budget IN ('envelopes', '503020')),
  needs             smallint NOT NULL DEFAULT 50 CHECK (needs BETWEEN 0 AND 100),
  wants             smallint NOT NULL DEFAULT 30 CHECK (wants BETWEEN 0 AND 100),
  jars              boolean NOT NULL DEFAULT false,
  pay_first         boolean NOT NULL DEFAULT false,
  pay_first_percent smallint NOT NULL DEFAULT 20 CHECK (pay_first_percent BETWEEN 1 AND 90),
  pay_first_day     smallint NOT NULL DEFAULT 10 CHECK (pay_first_day BETWEEN 1 AND 31),
  pay_first_done    date CHECK (extract(day FROM pay_first_done) = 1),
  week52            boolean NOT NULL DEFAULT false,
  week52_start      date,
  week52_down       boolean NOT NULL DEFAULT false,
  week52_done       smallint[] NOT NULL DEFAULT '{}',
  CHECK (needs + wants <= 100)
);

-- 50/30/20: a category is a need or a want. No row: guessed from the name.
CREATE TABLE category_kinds (
  category_id bigint PRIMARY KEY REFERENCES categories ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('need', 'want'))
);

-- Piggy banks: a goal with a due month and a monthly amount. Money stays on the accounts.
CREATE TABLE jars (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  household_id bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  name         text NOT NULL,
  target       numeric(14, 2) NOT NULL CHECK (target > 0),
  monthly      numeric(14, 2) NOT NULL CHECK (monthly > 0),
  start        date NOT NULL CHECK (extract(day FROM start) = 1),
  due          date NOT NULL CHECK (extract(day FROM due) = 1),
  initial      numeric(14, 2) NOT NULL DEFAULT 0 CHECK (initial >= 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, name),
  CHECK (due >= start)
);

CREATE TABLE jar_deposits (
  id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  jar_id bigint NOT NULL REFERENCES jars ON DELETE CASCADE,
  date   date NOT NULL,
  amount numeric(14, 2) NOT NULL CHECK (amount <> 0)
);
CREATE INDEX jar_deposits_jar ON jar_deposits (jar_id, date);
