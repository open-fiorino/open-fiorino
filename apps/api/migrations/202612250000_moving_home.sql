-- A person with an account may move to another home with what is theirs. A category that came with them is kept from
-- the others until one of its transactions is seen by them: its name alone would tell what a hidden account is for.
ALTER TABLE categories ADD COLUMN user_id bigint REFERENCES users ON DELETE SET NULL;

-- What of the accounts of others a person sees after coming to a home: as their owners set for new people.
CREATE FUNCTION give_default_levels(person bigint) RETURNS void LANGUAGE sql AS $$
  DELETE FROM account_access WHERE user_id = person;
  WITH seen AS (
    SELECT o.id AS owner, o.default_level AS level FROM users u
    JOIN users o ON o.household_id = u.household_id AND o.id <> u.id AND o.default_level <> 'full'
    WHERE u.id = person AND u.role <> 'child')
  INSERT INTO account_access (user_id, bank_account_id, broker_account_id, loan_id, level)
    SELECT person, a.id, NULL::bigint, NULL::bigint, s.level FROM bank_accounts a JOIN seen s ON s.owner = a.user_id
    UNION ALL
    SELECT person, NULL, a.id, NULL, s.level FROM broker_accounts a JOIN seen s ON s.owner = a.user_id
    UNION ALL
    SELECT person, NULL, NULL, a.id, s.level FROM loans a JOIN seen s ON s.owner = a.user_id;
$$;

CREATE OR REPLACE FUNCTION member_default_levels() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM give_default_levels(NEW.id);
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION member_grows_up() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM give_default_levels(NEW.id);
  RETURN NEW;
END $$;

-- Whether a person sees everything in a bank account, as `levelOf` in the app says; a balance alone is not that.
CREATE FUNCTION bank_account_open(account bigint, viewer bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM bank_accounts a
    JOIN users u ON u.id = viewer AND u.household_id = a.household_id
    LEFT JOIN account_access l ON l.bank_account_id = a.id AND l.user_id = viewer
    WHERE a.id = account AND (a.user_id = viewer
      OR u.role <> 'child' AND (a.user_id IS NULL OR coalesce(l.level, 'full') = 'full')))
$$;

-- Whether a person sees purchase `tx`: in an open account and not hidden from them.
CREATE FUNCTION tx_open(tx bigint, viewer bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM bank_tx t WHERE t.id = tx AND bank_account_open(t.account_id, viewer))
     AND NOT tx_hidden_from(tx, viewer)
$$;

-- A regular payment tells of the purchases it was made from, so it is hidden with any of them, also with their account.
CREATE OR REPLACE FUNCTION origin_hidden_from(txs bigint[], gone_from bigint[], viewer bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM unnest(txs) AS x LEFT JOIN bank_tx t ON t.id = x
                 WHERE CASE WHEN t.id IS NULL THEN viewer = ANY (gone_from) ELSE NOT tx_open(x, viewer) END)
$$;

-- The word of a rule is known to whoever sees any of the purchases it was made from; one of the app to everybody.
CREATE FUNCTION rule_hidden_from(txs bigint[], gone_from bigint[], viewer bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT txs <> '{}' AND NOT EXISTS (
    SELECT 1 FROM unnest(txs) AS x LEFT JOIN bank_tx t ON t.id = x
    WHERE CASE WHEN t.id IS NULL THEN NOT viewer = ANY (gone_from) ELSE tx_open(x, viewer) END)
$$;
DROP FUNCTION origin_hidden(bigint[], bigint[]);

-- Purchases removed keep hidden what was made from them, from the people who did not see them.
CREATE OR REPLACE FUNCTION keep_gone_from() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE home bigint; people bigint[];
BEGIN
  SELECT a.household_id, array_agg(u.id) INTO home, people
    FROM bank_accounts a JOIN users u ON u.household_id = a.household_id
    WHERE a.id = OLD.account_id AND NOT tx_open(OLD.id, u.id) GROUP BY 1;
  IF people IS NOT NULL THEN
    UPDATE category_rules SET gone_from = gone_from || people WHERE household_id = home AND OLD.id = ANY (tx_ids);
    UPDATE bills SET gone_from = gone_from || people WHERE household_id = home AND OLD.id = ANY (tx_ids);
  END IF;
  RETURN OLD;
END $$;
-- With a whole account the purchases go after it, when nobody can tell any more who saw them.
CREATE FUNCTION keep_account_gone_from() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE category_rules r SET gone_from = r.gone_from || x.people
    FROM (SELECT r2.id, array_agg(DISTINCT u.id) AS people FROM category_rules r2
          JOIN bank_tx t ON t.id = ANY (r2.tx_ids) AND t.account_id = OLD.id
          JOIN users u ON u.household_id = OLD.household_id AND NOT tx_open(t.id, u.id)
          WHERE r2.household_id = OLD.household_id GROUP BY r2.id) x WHERE r.id = x.id;
  UPDATE bills b SET gone_from = b.gone_from || x.people
    FROM (SELECT b2.id, array_agg(DISTINCT u.id) AS people FROM bills b2
          JOIN bank_tx t ON t.id = ANY (b2.tx_ids) AND t.account_id = OLD.id
          JOIN users u ON u.household_id = OLD.household_id AND NOT tx_open(t.id, u.id)
          WHERE b2.household_id = OLD.household_id GROUP BY b2.id) x WHERE b.id = x.id;
  RETURN OLD;
END $$;
CREATE TRIGGER bank_accounts_gone BEFORE DELETE ON bank_accounts
  FOR EACH ROW EXECUTE FUNCTION keep_account_gone_from();

-- Whether a person knows of a category: of the home, their own, in an envelope, or on a transaction or a part of one
-- they see.
CREATE FUNCTION category_seen(category bigint, viewer bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM categories c WHERE c.id = category AND (
      c.user_id IS NULL OR c.user_id = viewer
      OR EXISTS (SELECT 1 FROM envelope_categories e WHERE e.category_id = c.id)
      OR EXISTS (
        SELECT 1 FROM bank_accounts a JOIN bank_tx t ON t.account_id = a.id
        WHERE a.household_id = c.household_id AND bank_account_open(a.id, viewer) AND NOT tx_hidden_from(t.id, viewer)
          AND (t.category_id = c.id
               OR EXISTS (SELECT 1 FROM bank_tx_splits s WHERE s.tx_id = t.id AND s.category_id = c.id)))));
$$;
