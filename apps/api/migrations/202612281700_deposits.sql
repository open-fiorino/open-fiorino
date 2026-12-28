-- A term deposit at a bank: counted in savings from its first day, with interest after tax day by day.
CREATE TABLE deposits (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  household_id   bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  -- Null: the whole household's.
  user_id        bigint REFERENCES users ON DELETE CASCADE,
  bank           text NOT NULL CHECK (length(bank) BETWEEN 1 AND 60),
  currency       char(3) NOT NULL DEFAULT 'PLN',
  amount         numeric(14, 2) NOT NULL CHECK (amount > 0),
  -- Percent a year before tax.
  rate           numeric(7, 4) NOT NULL CHECK (rate >= 0 AND rate <= 100),
  start_on       date NOT NULL,
  -- The last day interest counts for.
  end_on         date NOT NULL CHECK (end_on >= start_on),
  capitalization text NOT NULL CHECK (capitalization IN ('end', 'monthly', 'quarterly', 'yearly')),
  -- What the person said happened: paid out, renewed or broken early, from `closed_on` on, with `received`.
  outcome        text CHECK (outcome IN ('paid', 'renewed', 'broken')),
  closed_on      date,
  received       numeric(14, 2) CHECK (received >= 0),
  renewed_from   bigint REFERENCES deposits ON DELETE SET NULL,
  -- The transfers that opened and ended it.
  start_tx_id    bigint REFERENCES bank_tx ON DELETE SET NULL,
  end_tx_id      bigint REFERENCES bank_tx ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ((outcome IS NULL) = (closed_on IS NULL) AND (outcome IS NULL) = (received IS NULL)),
  CHECK (closed_on > start_on)
);
CREATE INDEX deposits_household ON deposits (household_id);
CREATE INDEX deposits_user ON deposits (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX deposits_renewed_from ON deposits (renewed_from) WHERE renewed_from IS NOT NULL;
CREATE UNIQUE INDEX deposits_start_tx ON deposits (start_tx_id) WHERE start_tx_id IS NOT NULL;
CREATE UNIQUE INDEX deposits_end_tx ON deposits (end_tx_id) WHERE end_tx_id IS NOT NULL;

ALTER TABLE account_access ADD COLUMN deposit_id bigint REFERENCES deposits ON DELETE CASCADE;
ALTER TABLE account_access DROP CONSTRAINT account_access_check;
ALTER TABLE account_access ADD CHECK (num_nonnulls(bank_account_id, broker_account_id, loan_id, thing_id, deposit_id) = 1);
CREATE UNIQUE INDEX account_access_deposit ON account_access (user_id, deposit_id) WHERE deposit_id IS NOT NULL;
CREATE INDEX account_access_deposit_id ON account_access (deposit_id) WHERE deposit_id IS NOT NULL;

CREATE TRIGGER deposits_default_level AFTER INSERT ON deposits
  FOR EACH ROW EXECUTE FUNCTION account_default_level('deposit_id');

CREATE OR REPLACE FUNCTION give_default_levels(person bigint) RETURNS void LANGUAGE sql AS $$
  DELETE FROM account_access WHERE user_id = person;
  WITH seen AS (
    SELECT o.id AS owner, o.default_level AS level FROM users u
    JOIN users o ON o.household_id = u.household_id AND o.id <> u.id AND o.default_level <> 'full'
    WHERE u.id = person AND u.role <> 'child')
  INSERT INTO account_access (user_id, bank_account_id, broker_account_id, loan_id, thing_id, deposit_id, level)
    SELECT person, a.id, NULL::bigint, NULL::bigint, NULL::bigint, NULL::bigint, s.level
      FROM bank_accounts a JOIN seen s ON s.owner = a.user_id
    UNION ALL
    SELECT person, NULL, a.id, NULL, NULL, NULL, s.level FROM broker_accounts a JOIN seen s ON s.owner = a.user_id
    UNION ALL
    SELECT person, NULL, NULL, a.id, NULL, NULL, s.level FROM loans a JOIN seen s ON s.owner = a.user_id
    UNION ALL
    SELECT person, NULL, NULL, NULL, a.id, NULL, s.level FROM things a JOIN seen s ON s.owner = a.user_id
    UNION ALL
    SELECT person, NULL, NULL, NULL, NULL, a.id, s.level FROM deposits a JOIN seen s ON s.owner = a.user_id;
$$;
