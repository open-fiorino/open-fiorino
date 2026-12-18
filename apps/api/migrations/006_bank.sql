CREATE TABLE bank_accounts (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id        bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  name           text NOT NULL,
  bank           text NOT NULL DEFAULT '',
  number         text NOT NULL DEFAULT '',
  currency       char(3) NOT NULL DEFAULT 'PLN',
  cash           boolean NOT NULL DEFAULT false,
  balance        numeric(18, 2),
  balance_date   date,
  balance_source text CHECK (balance_source IN ('file', 'manual')),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX bank_accounts_number ON bank_accounts (user_id, number) WHERE number <> '';

CREATE TABLE categories (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  name    text NOT NULL,
  UNIQUE (user_id, name)
);

CREATE TABLE category_rules (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  pattern     text NOT NULL,
  category_id bigint NOT NULL REFERENCES categories ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, pattern)
);

CREATE TABLE bank_tx (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  account_id      bigint NOT NULL REFERENCES bank_accounts ON DELETE CASCADE,
  import_id       bigint REFERENCES imports ON DELETE CASCADE,
  source          text NOT NULL CHECK (source IN ('file', 'manual')),
  fingerprint     text NOT NULL,
  occurrence      integer NOT NULL DEFAULT 1,
  date            date NOT NULL,
  amount          numeric(18, 2) NOT NULL,
  description     text NOT NULL DEFAULT '',
  counterparty    text NOT NULL DEFAULT '',
  counter_account text NOT NULL DEFAULT '',
  category_id     bigint REFERENCES categories ON DELETE SET NULL,
  category_by     text CHECK (category_by IN ('rule', 'user')),
  transfer        boolean NOT NULL DEFAULT false,
  transfer_by     text CHECK (transfer_by IN ('auto', 'user')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, fingerprint, occurrence)
);
CREATE INDEX bank_tx_user ON bank_tx (user_id, date);
