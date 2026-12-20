-- Every screen reads transactions through these functions, and they read those of all homes on the server to show one.
-- The home is a condition inside them now, and what is the same for all rows is found once.

CREATE INDEX bank_accounts_household ON bank_accounts (household_id);

-- Ids of the accounts of the home of `viewer`, also those hidden from the person.
CREATE FUNCTION home_accounts(viewer bigint) RETURNS SETOF bigint
LANGUAGE sql STABLE AS $$
  SELECT a.id FROM bank_accounts a WHERE a.household_id = (SELECT u.household_id FROM users u WHERE u.id = viewer)
$$;

CREATE OR REPLACE FUNCTION seen_tx(viewer bigint) RETURNS SETOF bank_tx
LANGUAGE sql STABLE AS $$
  SELECT t.* FROM bank_tx t CROSS JOIN (SELECT (SELECT hidden_numbers(viewer)) AS p OFFSET 0) h
  WHERE t.account_id = ANY (ARRAY(SELECT home_accounts(viewer)))
    AND t.id NOT IN (SELECT hidden_tx(viewer)) AND (NOT t.transfer OR tx_transfer_seen(t.transfer, t.transfer_account_id, viewer))
    AND NOT tx_shows_number(t, h.p)
  UNION ALL
  SELECT (jsonb_populate_record(t, tx_without_numbers(t, h.p))).*
  FROM bank_tx t CROSS JOIN (SELECT (SELECT hidden_numbers(viewer)) AS p OFFSET 0) h
  WHERE t.account_id = ANY (ARRAY(SELECT home_accounts(viewer)))
    AND t.id NOT IN (SELECT hidden_tx(viewer)) AND (NOT t.transfer OR tx_transfer_seen(t.transfer, t.transfer_account_id, viewer))
    AND tx_shows_number(t, h.p)
  UNION ALL
  SELECT (jsonb_populate_record(t, '{"transfer": false, "transfer_by": null, "transfer_account_id": null}'::jsonb
                                   || tx_without_numbers(t, h.p))).*
  FROM bank_tx t CROSS JOIN (SELECT (SELECT hidden_numbers(viewer)) AS p OFFSET 0) h
  WHERE t.account_id = ANY (ARRAY(SELECT home_accounts(viewer)))
    AND t.id NOT IN (SELECT hidden_tx(viewer)) AND t.transfer AND NOT tx_transfer_seen(t.transfer, t.transfer_account_id, viewer)
  UNION ALL
  SELECT (jsonb_populate_record(NULL::bank_tx, jsonb_build_object(
    'id', personal_row_id(t.account_id, h.hidden_by, date_trunc('month', t.date)::date, tx_transfer_seen(t.transfer, t.transfer_account_id, viewer)), 'account_id', t.account_id, 'source', 'personal', 'fingerprint', 'personal:' || h.hidden_by,
    'occurrence', 1, 'date', date_trunc('month', t.date)::date, 'amount', sum(t.amount),
    'description', 'Wydatki osobiste: ' || u.name, 'counterparty', '', 'counter_account', '',
    'transfer', tx_transfer_seen(t.transfer, t.transfer_account_id, viewer), 'note', '', 'tags', '{}'::text[], 'not_duplicate', true, 'created_at', now()))).*
  FROM bank_tx t JOIN tx_hidden h ON h.tx_id = t.id AND h.user_id = viewer
    AND (h.until IS NULL OR h.until > current_date)
  JOIN users u ON u.id = h.hidden_by
  WHERE t.account_id = ANY (ARRAY(SELECT home_accounts(viewer)))
  GROUP BY t.account_id, h.hidden_by, u.name, date_trunc('month', t.date), tx_transfer_seen(t.transfer, t.transfer_account_id, viewer)
$$;

CREATE OR REPLACE FUNCTION seen_tx_parts(viewer bigint)
RETURNS TABLE (tx_id bigint, account_id bigint, date date, transfer boolean, amount numeric,
               category_id bigint, pln numeric, hidden_by bigint)
LANGUAGE sql STABLE AS $$
  SELECT p.tx_id, p.account_id, p.date, tx_transfer_seen(p.transfer, p.transfer_account_id, viewer), p.amount,
         p.category_id, p.pln, NULL::bigint
  FROM bank_tx_parts p
  WHERE p.account_id = ANY (ARRAY(SELECT home_accounts(viewer))) AND p.tx_id NOT IN (SELECT hidden_tx(viewer))
  UNION ALL
  SELECT personal_row_id(t.account_id, h.hidden_by, date_trunc('month', t.date)::date, tx_transfer_seen(t.transfer, t.transfer_account_id, viewer)), t.account_id, date_trunc('month', t.date)::date, tx_transfer_seen(t.transfer, t.transfer_account_id, viewer), sum(t.amount), NULL::bigint,
         sum(pln(t)), h.hidden_by
  FROM bank_tx t JOIN tx_hidden h ON h.tx_id = t.id AND h.user_id = viewer
    AND (h.until IS NULL OR h.until > current_date)
  WHERE t.account_id = ANY (ARRAY(SELECT home_accounts(viewer)))
  GROUP BY t.account_id, h.hidden_by, date_trunc('month', t.date), tx_transfer_seen(t.transfer, t.transfer_account_id, viewer)
$$;

CREATE OR REPLACE FUNCTION counted_tx(viewer bigint) RETURNS SETOF bank_tx
LANGUAGE sql STABLE AS $$
  SELECT t.* FROM seen_tx(viewer) t WHERE t.id <> ALL (ARRAY(SELECT possible_duplicates(viewer)))
$$;

CREATE OR REPLACE FUNCTION counted_tx_parts(viewer bigint)
RETURNS TABLE (tx_id bigint, account_id bigint, date date, transfer boolean, amount numeric,
               category_id bigint, pln numeric, hidden_by bigint)
LANGUAGE sql STABLE AS $$
  SELECT p.* FROM seen_tx_parts(viewer) p WHERE p.tx_id <> ALL (ARRAY(SELECT possible_duplicates(viewer)))
$$;
