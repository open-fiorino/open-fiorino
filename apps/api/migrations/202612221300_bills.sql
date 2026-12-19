CREATE TABLE bills (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  household_id bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  account_id   bigint REFERENCES bank_accounts ON DELETE CASCADE,
  category_id  bigint REFERENCES categories ON DELETE SET NULL,
  status       text NOT NULL CHECK (status IN ('active', 'rejected')),
  kind         text NOT NULL CHECK (kind IN ('payment', 'income')),
  name         text NOT NULL,
  pattern      text NOT NULL,
  amount       numeric(14, 2) NOT NULL CHECK (amount > 0),
  cycle        text NOT NULL CHECK (cycle IN ('monthly', 'bimonthly', 'quarterly', 'yearly')),
  anchor       date NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bills_household ON bills (household_id);
CREATE INDEX bills_account ON bills (account_id);
