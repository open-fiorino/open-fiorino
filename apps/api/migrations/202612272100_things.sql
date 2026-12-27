-- A home, a car or another thing of value, counted in net wealth from its purchase to its sale.
CREATE TABLE things (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  household_id bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  -- Null: the whole household's.
  user_id      bigint REFERENCES users ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('home', 'car', 'other')),
  name         text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  bought_on    date NOT NULL,
  price        numeric(14, 2) NOT NULL CHECK (price >= 0),
  loan_id      bigint REFERENCES loans ON DELETE SET NULL,
  sold_on      date CHECK (sold_on > bought_on),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX things_household ON things (household_id);
CREATE INDEX things_user ON things (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX things_loan ON things (loan_id) WHERE loan_id IS NOT NULL;

-- Values the person typed after the purchase.
CREATE TABLE thing_values (
  thing_id bigint NOT NULL REFERENCES things ON DELETE CASCADE,
  date     date NOT NULL,
  value    numeric(14, 2) NOT NULL CHECK (value >= 0),
  PRIMARY KEY (thing_id, date)
);

-- Eurostat's quarterly index of prices of existing dwellings in Poland, 2015 = 100, for the whole server.
CREATE TABLE house_prices (
  quarter char(7) PRIMARY KEY CHECK (quarter ~ '^\d{4}-Q[1-4]$'),
  value   double precision NOT NULL CHECK (value > 0)
);

ALTER TABLE account_access ADD COLUMN thing_id bigint REFERENCES things ON DELETE CASCADE;
ALTER TABLE account_access DROP CONSTRAINT account_access_check;
ALTER TABLE account_access ADD CHECK (num_nonnulls(bank_account_id, broker_account_id, loan_id, thing_id) = 1);
CREATE UNIQUE INDEX account_access_thing ON account_access (user_id, thing_id) WHERE thing_id IS NOT NULL;
CREATE INDEX account_access_thing_id ON account_access (thing_id) WHERE thing_id IS NOT NULL;

CREATE TRIGGER things_default_level AFTER INSERT ON things
  FOR EACH ROW EXECUTE FUNCTION account_default_level('thing_id');

CREATE OR REPLACE FUNCTION give_default_levels(person bigint) RETURNS void LANGUAGE sql AS $$
  DELETE FROM account_access WHERE user_id = person;
  WITH seen AS (
    SELECT o.id AS owner, o.default_level AS level FROM users u
    JOIN users o ON o.household_id = u.household_id AND o.id <> u.id AND o.default_level <> 'full'
    WHERE u.id = person AND u.role <> 'child')
  INSERT INTO account_access (user_id, bank_account_id, broker_account_id, loan_id, thing_id, level)
    SELECT person, a.id, NULL::bigint, NULL::bigint, NULL::bigint, s.level FROM bank_accounts a JOIN seen s ON s.owner = a.user_id
    UNION ALL
    SELECT person, NULL, a.id, NULL, NULL, s.level FROM broker_accounts a JOIN seen s ON s.owner = a.user_id
    UNION ALL
    SELECT person, NULL, NULL, a.id, NULL, s.level FROM loans a JOIN seen s ON s.owner = a.user_id
    UNION ALL
    SELECT person, NULL, NULL, NULL, a.id, s.level FROM things a JOIN seen s ON s.owner = a.user_id;
$$;

-- The value of a home typed on a loan becomes a home joined to it, bought when the money was given out. The value is
-- also kept as typed today, so today's net wealth with the home stays what it was.
CREATE TEMP TABLE homes_of_loans ON COMMIT DROP AS
  SELECT l.id AS loan_id, l.household_id, l.user_id, left(l.name, 60) AS name, l.home_value,
         coalesce((SELECT min((p ->> 'date')::date) FROM jsonb_array_elements(l.payouts) p WHERE p ->> 'date' IS NOT NULL),
                  CASE WHEN l.signed < l.first_due THEN l.signed END,
                  (l.first_due - interval '1 month')::date) AS bought_on
  FROM loans l WHERE l.home_value IS NOT NULL;
INSERT INTO things (household_id, user_id, kind, name, bought_on, price, loan_id)
  SELECT household_id, user_id, 'home', name, bought_on, home_value, loan_id FROM homes_of_loans;
-- Whoever saw the loan sees its home the same way.
DELETE FROM account_access WHERE thing_id IS NOT NULL;
INSERT INTO account_access (user_id, thing_id, level)
  SELECT a.user_id, t.id, a.level FROM account_access a JOIN things t ON t.loan_id = a.loan_id;
INSERT INTO thing_values (thing_id, date, value)
  SELECT id, current_date, price FROM things WHERE current_date > bought_on;

ALTER TABLE loans DROP COLUMN home_value;
