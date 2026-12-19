-- A child who becomes an adult sees the others' own accounts at their owners' default level, like a new adult.
CREATE FUNCTION member_grows_up() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM account_access WHERE user_id = NEW.id;
  INSERT INTO account_access (user_id, bank_account_id, level)
    SELECT NEW.id, a.id, o.default_level FROM bank_accounts a JOIN users o ON o.id = a.user_id
    WHERE a.household_id = NEW.household_id AND o.id <> NEW.id AND o.default_level <> 'full';
  INSERT INTO account_access (user_id, broker_account_id, level)
    SELECT NEW.id, a.id, o.default_level FROM broker_accounts a JOIN users o ON o.id = a.user_id
    WHERE a.household_id = NEW.household_id AND o.id <> NEW.id AND o.default_level <> 'full';
  INSERT INTO account_access (user_id, loan_id, level)
    SELECT NEW.id, a.id, o.default_level FROM loans a JOIN users o ON o.id = a.user_id
    WHERE a.household_id = NEW.household_id AND o.id <> NEW.id AND o.default_level <> 'full';
  RETURN NEW;
END $$;
CREATE TRIGGER users_grow_up AFTER UPDATE OF role ON users
  FOR EACH ROW WHEN (OLD.role = 'child' AND NEW.role <> 'child') EXECUTE FUNCTION member_grows_up();
