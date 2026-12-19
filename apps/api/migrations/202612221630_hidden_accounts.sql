-- The account on the other side of an automatic own transfer; a person who does not see it sees an
-- ordinary expense or income instead, so the pair does not reveal the hidden account.
ALTER TABLE bank_tx ADD COLUMN transfer_account_id bigint REFERENCES bank_accounts ON DELETE SET NULL;
CREATE INDEX bank_tx_transfer_account ON bank_tx (transfer_account_id) WHERE transfer_account_id IS NOT NULL;

UPDATE bank_tx t SET transfer_account_id = (
  SELECT o.id FROM bank_accounts o JOIN bank_accounts a ON a.id = t.account_id
  WHERE o.household_id = a.household_id AND o.number <> '' AND o.number = t.counter_account AND o.id <> a.id
  ORDER BY o.id LIMIT 1)
WHERE t.transfer_by = 'auto';
UPDATE bank_tx t SET transfer_account_id = (
  SELECT o.account_id FROM bank_tx o
  JOIN bank_accounts oa ON oa.id = o.account_id JOIN bank_accounts a ON a.id = t.account_id
  WHERE oa.household_id = a.household_id AND o.account_id <> t.account_id AND o.transfer_by = 'auto'
    AND o.amount = -t.amount AND abs(o.date - t.date) <= 3
  ORDER BY abs(o.date - t.date), o.id LIMIT 1)
WHERE t.transfer_by = 'auto' AND t.transfer_account_id IS NULL;

-- Several people of a household may keep an account with the same number: one of them may not see the
-- other's, and uploading a statement must not tell them it exists.
DROP INDEX bank_accounts_number;
CREATE UNIQUE INDEX bank_accounts_number ON bank_accounts (household_id, user_id, number) NULLS NOT DISTINCT
  WHERE number <> '';
ALTER TABLE broker_accounts DROP CONSTRAINT broker_accounts_household_id_broker_number_key,
  ADD CONSTRAINT broker_accounts_number UNIQUE NULLS NOT DISTINCT (household_id, user_id, broker, number);

-- Whether person `viewer` sees bank account `account` at all (in full or its balance).
-- Mirrors `levelOf` in apps/api/src/common/access.ts; both change together.
CREATE FUNCTION bank_account_seen(account bigint, viewer bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM bank_accounts a
    JOIN users u ON u.id = viewer AND u.household_id = a.household_id
    LEFT JOIN account_access l ON l.bank_account_id = a.id AND l.user_id = viewer
    WHERE a.id = account AND (
      a.user_id = viewer
      OR CASE WHEN u.role = 'child' THEN coalesce(l.level, 'hidden') <> 'hidden'
              ELSE a.user_id IS NULL OR coalesce(l.level, 'full') <> 'hidden' END))
$$;

-- Whether `viewer` sees a transaction as an own transfer: not when its other side is an account hidden from them.
CREATE FUNCTION tx_transfer_seen(transfer boolean, partner bigint, viewer bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT transfer AND (partner IS NULL OR bank_account_seen(partner, viewer))
$$;

CREATE OR REPLACE VIEW bank_tx_parts AS
SELECT t.id AS tx_id, t.account_id, t.date, t.transfer, t.amount, t.category_id, pln(t) AS pln,
       t.transfer_account_id
FROM bank_tx t WHERE NOT EXISTS (SELECT 1 FROM bank_tx_splits s WHERE s.tx_id = t.id)
UNION ALL
SELECT t.id, t.account_id, t.date, t.transfer, s.amount, s.category_id,
       round(s.amount * fx_rate(a.currency, t.date)::numeric, 2), t.transfer_account_id
FROM bank_tx_splits s JOIN bank_tx t ON t.id = s.tx_id JOIN bank_accounts a ON a.id = t.account_id;

CREATE OR REPLACE FUNCTION seen_tx(viewer bigint) RETURNS SETOF bank_tx
LANGUAGE sql STABLE AS $$
  SELECT t.* FROM bank_tx t
  WHERE NOT tx_hidden_from(t.id, viewer) AND (NOT t.transfer OR tx_transfer_seen(t.transfer, t.transfer_account_id, viewer))
  UNION ALL
  SELECT (jsonb_populate_record(t, '{"transfer": false, "transfer_by": null, "transfer_account_id": null}')).*
  FROM bank_tx t
  WHERE NOT tx_hidden_from(t.id, viewer) AND t.transfer AND NOT tx_transfer_seen(t.transfer, t.transfer_account_id, viewer)
  UNION ALL
  SELECT (jsonb_populate_record(NULL::bank_tx, jsonb_build_object(
    'id', personal_row_id(t.account_id, h.hidden_by, date_trunc('month', t.date)::date, tx_transfer_seen(t.transfer, t.transfer_account_id, viewer)), 'account_id', t.account_id, 'source', 'personal', 'fingerprint', 'personal:' || h.hidden_by,
    'occurrence', 1, 'date', date_trunc('month', t.date)::date, 'amount', sum(t.amount),
    'description', 'Wydatki osobiste: ' || u.name, 'counterparty', '', 'counter_account', '',
    'transfer', tx_transfer_seen(t.transfer, t.transfer_account_id, viewer), 'note', '', 'tags', '{}'::text[], 'not_duplicate', true, 'created_at', now()))).*
  FROM bank_tx t JOIN tx_hidden h ON h.tx_id = t.id AND h.user_id = viewer
    AND (h.until IS NULL OR h.until > current_date)
  JOIN users u ON u.id = h.hidden_by
  GROUP BY t.account_id, h.hidden_by, u.name, date_trunc('month', t.date), tx_transfer_seen(t.transfer, t.transfer_account_id, viewer)
$$;

CREATE OR REPLACE FUNCTION seen_tx_parts(viewer bigint)
RETURNS TABLE (tx_id bigint, account_id bigint, date date, transfer boolean, amount numeric,
               category_id bigint, pln numeric, hidden_by bigint)
LANGUAGE sql STABLE AS $$
  SELECT p.tx_id, p.account_id, p.date, tx_transfer_seen(p.transfer, p.transfer_account_id, viewer), p.amount,
         p.category_id, p.pln, NULL::bigint
  FROM bank_tx_parts p WHERE NOT tx_hidden_from(p.tx_id, viewer)
  UNION ALL
  SELECT personal_row_id(t.account_id, h.hidden_by, date_trunc('month', t.date)::date, tx_transfer_seen(t.transfer, t.transfer_account_id, viewer)), t.account_id, date_trunc('month', t.date)::date, tx_transfer_seen(t.transfer, t.transfer_account_id, viewer), sum(t.amount), NULL::bigint,
         sum(pln(t)), h.hidden_by
  FROM bank_tx t JOIN tx_hidden h ON h.tx_id = t.id AND h.user_id = viewer
    AND (h.until IS NULL OR h.until > current_date)
  GROUP BY t.account_id, h.hidden_by, date_trunc('month', t.date), tx_transfer_seen(t.transfer, t.transfer_account_id, viewer)
$$;
