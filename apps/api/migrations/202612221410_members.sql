-- A one-time link that lets a new person into a household with a role.
CREATE TABLE invites (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  household_id bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  email        text NOT NULL,
  role         text NOT NULL CHECK (role IN ('owner', 'manager', 'viewer', 'child')),
  created_by   bigint REFERENCES users ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  used_by      bigint REFERENCES users ON DELETE SET NULL,
  revoked_at   timestamptz
);
CREATE INDEX invites_household ON invites (household_id);

-- Access taken away: the person stays in the household with their data, but cannot sign in.
ALTER TABLE users
  ADD COLUMN disabled_at timestamptz,
  ADD COLUMN default_level text NOT NULL DEFAULT 'full' CHECK (default_level IN ('full', 'balance', 'hidden'));

-- "Whose money" picked on this device: null the whole household, 'shared', or a person's id.
ALTER TABLE sessions ADD COLUMN whose text;

-- Envelopes and jars for one person, e.g. a child's pocket money; null for the whole household.
ALTER TABLE envelopes ADD COLUMN user_id bigint REFERENCES users ON DELETE SET NULL;
ALTER TABLE jars ADD COLUMN user_id bigint REFERENCES users ON DELETE SET NULL;

-- A new own account starts with its owner's default level for the other adults of the household.
CREATE FUNCTION account_default_level() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.user_id IS NOT NULL THEN
    EXECUTE format(
      'INSERT INTO account_access (user_id, %I, level)
       SELECT u.id, $1, o.default_level FROM users o
       JOIN users u ON u.household_id = o.household_id AND u.id <> o.id AND u.role <> ''child''
       WHERE o.id = $2 AND o.default_level <> ''full''
       ON CONFLICT DO NOTHING', TG_ARGV[0])
    USING NEW.id, NEW.user_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bank_accounts_default_level AFTER INSERT ON bank_accounts
  FOR EACH ROW EXECUTE FUNCTION account_default_level('bank_account_id');
CREATE TRIGGER broker_accounts_default_level AFTER INSERT ON broker_accounts
  FOR EACH ROW EXECUTE FUNCTION account_default_level('broker_account_id');
CREATE TRIGGER loans_default_level AFTER INSERT ON loans
  FOR EACH ROW EXECUTE FUNCTION account_default_level('loan_id');

-- A new adult in the household sees the others' own accounts at their owners' default level.
CREATE FUNCTION member_default_levels() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.role <> 'child' THEN
    INSERT INTO account_access (user_id, bank_account_id, level)
      SELECT NEW.id, a.id, o.default_level FROM bank_accounts a JOIN users o ON o.id = a.user_id
      WHERE a.household_id = NEW.household_id AND o.id <> NEW.id AND o.default_level <> 'full'
      ON CONFLICT DO NOTHING;
    INSERT INTO account_access (user_id, broker_account_id, level)
      SELECT NEW.id, a.id, o.default_level FROM broker_accounts a JOIN users o ON o.id = a.user_id
      WHERE a.household_id = NEW.household_id AND o.id <> NEW.id AND o.default_level <> 'full'
      ON CONFLICT DO NOTHING;
    INSERT INTO account_access (user_id, loan_id, level)
      SELECT NEW.id, a.id, o.default_level FROM loans a JOIN users o ON o.id = a.user_id
      WHERE a.household_id = NEW.household_id AND o.id <> NEW.id AND o.default_level <> 'full'
      ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER users_default_levels AFTER INSERT ON users
  FOR EACH ROW EXECUTE FUNCTION member_default_levels();
