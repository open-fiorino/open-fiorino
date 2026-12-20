-- The functions behind sums of transactions gave the right answer one row at a time, which took seconds for a long
-- history. They give the same answers here, found once for everything a person sees.

-- Ids of purchases hidden from `viewer` today; `tx_hidden_from` says it of one.
CREATE FUNCTION hidden_tx(viewer bigint) RETURNS SETOF bigint
LANGUAGE sql STABLE AS $$
  SELECT h.tx_id FROM tx_hidden h WHERE h.user_id = viewer AND (h.until IS NULL OR h.until > current_date)
$$;

-- Ids of possible duplicates in the home of `viewer`: an earlier transaction of the same account, day and amount came
-- from another statement or was typed in, and is not hidden from the person. Same as `maybe_duplicate` of one.
CREATE FUNCTION possible_duplicates(viewer bigint) RETURNS SETOF bigint
LANGUAGE sql STABLE AS $$
  SELECT x.id FROM (
    SELECT t.id, t.not_duplicate, coalesce(t.import_id, 0) AS source,
           min(coalesce(t.import_id, 0)) FILTER (WHERE t.id NOT IN (SELECT hidden_tx(viewer))) OVER earlier AS low,
           max(coalesce(t.import_id, 0)) FILTER (WHERE t.id NOT IN (SELECT hidden_tx(viewer))) OVER earlier AS high
    FROM users u JOIN bank_accounts a ON a.household_id = u.household_id JOIN bank_tx t ON t.account_id = a.id
    WHERE u.id = viewer
    WINDOW earlier AS (PARTITION BY t.account_id, t.date, t.amount ORDER BY t.id
                       ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)
  ) x WHERE NOT x.not_duplicate AND (x.low <> x.source OR x.high <> x.source)
$$;

CREATE OR REPLACE FUNCTION seen_tx(viewer bigint) RETURNS SETOF bank_tx
LANGUAGE sql STABLE AS $$
  SELECT t.* FROM bank_tx t CROSS JOIN (SELECT hidden_numbers(viewer) AS p OFFSET 0) h
  WHERE t.id NOT IN (SELECT hidden_tx(viewer)) AND (NOT t.transfer OR tx_transfer_seen(t.transfer, t.transfer_account_id, viewer))
    AND NOT tx_shows_number(t, h.p)
  UNION ALL
  SELECT (jsonb_populate_record(t, tx_without_numbers(t, h.p))).*
  FROM bank_tx t CROSS JOIN (SELECT hidden_numbers(viewer) AS p OFFSET 0) h
  WHERE t.id NOT IN (SELECT hidden_tx(viewer)) AND (NOT t.transfer OR tx_transfer_seen(t.transfer, t.transfer_account_id, viewer))
    AND tx_shows_number(t, h.p)
  UNION ALL
  SELECT (jsonb_populate_record(t, '{"transfer": false, "transfer_by": null, "transfer_account_id": null}'::jsonb
                                   || tx_without_numbers(t, h.p))).*
  FROM bank_tx t CROSS JOIN (SELECT hidden_numbers(viewer) AS p OFFSET 0) h
  WHERE t.id NOT IN (SELECT hidden_tx(viewer)) AND t.transfer AND NOT tx_transfer_seen(t.transfer, t.transfer_account_id, viewer)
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
  FROM bank_tx_parts p WHERE p.tx_id NOT IN (SELECT hidden_tx(viewer))
  UNION ALL
  SELECT personal_row_id(t.account_id, h.hidden_by, date_trunc('month', t.date)::date, tx_transfer_seen(t.transfer, t.transfer_account_id, viewer)), t.account_id, date_trunc('month', t.date)::date, tx_transfer_seen(t.transfer, t.transfer_account_id, viewer), sum(t.amount), NULL::bigint,
         sum(pln(t)), h.hidden_by
  FROM bank_tx t JOIN tx_hidden h ON h.tx_id = t.id AND h.user_id = viewer
    AND (h.until IS NULL OR h.until > current_date)
  GROUP BY t.account_id, h.hidden_by, date_trunc('month', t.date), tx_transfer_seen(t.transfer, t.transfer_account_id, viewer)
$$;

CREATE OR REPLACE FUNCTION counted_tx(viewer bigint) RETURNS SETOF bank_tx
LANGUAGE sql STABLE AS $$
  SELECT t.* FROM seen_tx(viewer) t WHERE t.id NOT IN (SELECT possible_duplicates(viewer))
$$;

CREATE OR REPLACE FUNCTION counted_tx_parts(viewer bigint)
RETURNS TABLE (tx_id bigint, account_id bigint, date date, transfer boolean, amount numeric,
               category_id bigint, pln numeric, hidden_by bigint)
LANGUAGE sql STABLE AS $$
  SELECT p.* FROM seen_tx_parts(viewer) p WHERE p.tx_id NOT IN (SELECT possible_duplicates(viewer))
$$;
