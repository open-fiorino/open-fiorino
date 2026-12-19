CREATE TABLE households (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       text NOT NULL DEFAULT 'Nasz dom',
  created_at timestamptz NOT NULL DEFAULT now(),
  first_user bigint
);
INSERT INTO households (name, created_at, first_user) SELECT household, created_at, id FROM users ORDER BY id;

ALTER TABLE users
  ADD COLUMN household_id bigint REFERENCES households,
  ADD COLUMN role text NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'manager', 'viewer', 'child'));
UPDATE users u SET household_id = h.id FROM households h WHERE h.first_user = u.id;
ALTER TABLE users ALTER COLUMN household_id SET NOT NULL, ALTER COLUMN role DROP DEFAULT, DROP COLUMN household;
ALTER TABLE households DROP COLUMN first_user;
CREATE INDEX users_household ON users (household_id);

-- Envelopes, categories and rules belong to the household.
ALTER TABLE categories ADD COLUMN household_id bigint REFERENCES households ON DELETE CASCADE;
UPDATE categories t SET household_id = u.household_id FROM users u WHERE u.id = t.user_id;
ALTER TABLE categories ALTER COLUMN household_id SET NOT NULL, DROP COLUMN user_id;
ALTER TABLE categories ADD UNIQUE (household_id, name);

ALTER TABLE category_rules ADD COLUMN household_id bigint REFERENCES households ON DELETE CASCADE;
UPDATE category_rules t SET household_id = u.household_id FROM users u WHERE u.id = t.user_id;
ALTER TABLE category_rules ALTER COLUMN household_id SET NOT NULL, DROP COLUMN user_id;
ALTER TABLE category_rules ADD UNIQUE (household_id, pattern);

ALTER TABLE envelopes ADD COLUMN household_id bigint REFERENCES households ON DELETE CASCADE;
UPDATE envelopes t SET household_id = u.household_id FROM users u WHERE u.id = t.user_id;
ALTER TABLE envelopes ALTER COLUMN household_id SET NOT NULL, DROP COLUMN user_id;
ALTER TABLE envelopes ADD UNIQUE (household_id, name);

-- Accounts and loans: in a household, with an owner (user_id) or shared (user_id IS NULL).
ALTER TABLE bank_accounts ADD COLUMN household_id bigint REFERENCES households ON DELETE CASCADE;
UPDATE bank_accounts t SET household_id = u.household_id FROM users u WHERE u.id = t.user_id;
ALTER TABLE bank_accounts ALTER COLUMN household_id SET NOT NULL, ALTER COLUMN user_id DROP NOT NULL;
DROP INDEX bank_accounts_number;
CREATE UNIQUE INDEX bank_accounts_number ON bank_accounts (household_id, number) WHERE number <> '';

ALTER TABLE broker_accounts ADD COLUMN household_id bigint REFERENCES households ON DELETE CASCADE;
UPDATE broker_accounts t SET household_id = u.household_id FROM users u WHERE u.id = t.user_id;
ALTER TABLE broker_accounts ALTER COLUMN household_id SET NOT NULL, ALTER COLUMN user_id DROP NOT NULL,
  DROP CONSTRAINT broker_accounts_user_id_broker_number_key;
ALTER TABLE broker_accounts ADD UNIQUE (household_id, broker, number);

ALTER TABLE loans ADD COLUMN household_id bigint REFERENCES households ON DELETE CASCADE;
UPDATE loans t SET household_id = u.household_id FROM users u WHERE u.id = t.user_id;
ALTER TABLE loans ALTER COLUMN household_id SET NOT NULL, ALTER COLUMN user_id DROP NOT NULL;
CREATE INDEX loans_household ON loans (household_id);

-- Rows follow their account.
ALTER TABLE bank_tx DROP COLUMN user_id;
CREATE INDEX bank_tx_account ON bank_tx (account_id, date);
ALTER TABLE broker_ops DROP COLUMN user_id;
CREATE INDEX broker_ops_account ON broker_ops (account_id, time);

-- An upload stays with the household and its account; the person who sent it may leave.
ALTER TABLE imports
  ADD COLUMN household_id bigint REFERENCES households ON DELETE CASCADE,
  ADD COLUMN bank_account_id bigint REFERENCES bank_accounts ON DELETE CASCADE,
  ADD COLUMN broker_account_id bigint REFERENCES broker_accounts ON DELETE CASCADE;
UPDATE imports t SET household_id = u.household_id FROM users u WHERE u.id = t.user_id;
UPDATE imports i SET bank_account_id = (SELECT min(x.account_id) FROM bank_tx x WHERE x.import_id = i.id);
UPDATE imports i SET broker_account_id = (SELECT min(x.account_id) FROM broker_ops x WHERE x.import_id = i.id);
ALTER TABLE imports ALTER COLUMN household_id SET NOT NULL, ALTER COLUMN user_id DROP NOT NULL,
  DROP CONSTRAINT imports_user_id_fkey,
  ADD FOREIGN KEY (user_id) REFERENCES users ON DELETE SET NULL;

-- What another person sees of an account: full, balance only or hidden. No row: the default.
CREATE TABLE account_access (
  user_id           bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  bank_account_id   bigint REFERENCES bank_accounts ON DELETE CASCADE,
  broker_account_id bigint REFERENCES broker_accounts ON DELETE CASCADE,
  loan_id           bigint REFERENCES loans ON DELETE CASCADE,
  level             text NOT NULL CHECK (level IN ('full', 'balance', 'hidden')),
  CHECK (num_nonnulls(bank_account_id, broker_account_id, loan_id) = 1)
);
CREATE UNIQUE INDEX account_access_bank ON account_access (user_id, bank_account_id) WHERE bank_account_id IS NOT NULL;
CREATE UNIQUE INDEX account_access_broker ON account_access (user_id, broker_account_id) WHERE broker_account_id IS NOT NULL;
CREATE UNIQUE INDEX account_access_loan ON account_access (user_id, loan_id) WHERE loan_id IS NOT NULL;
