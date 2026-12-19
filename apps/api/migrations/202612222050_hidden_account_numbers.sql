-- Numbers of the household's bank accounts hidden from `viewer`, as one case-insensitive pattern that also
-- finds them written with spaces, dashes or "PL" in front; null when none. A number the viewer also has on
-- an account they see is not secret and stays.
CREATE FUNCTION hidden_numbers(viewer bigint) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT '(PL[\s-]*)?(' || string_agg(DISTINCT regexp_replace(a.number, '(\d)(?=\d)', '\1[\s-]*', 'g'), '|') || ')'
  FROM bank_accounts a JOIN users u ON u.id = viewer AND u.household_id = a.household_id
  WHERE a.number ~ '^\d{10,}$' AND NOT bank_account_seen(a.id, viewer)
    AND NOT EXISTS (SELECT 1 FROM bank_accounts s
                    WHERE s.household_id = a.household_id AND s.number = a.number AND bank_account_seen(s.id, viewer))
$$;

-- `txt` without the numbers of pattern `hidden` (from `hidden_numbers`).
CREATE FUNCTION without_numbers(txt text, hidden text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN hidden IS NULL OR txt !~* hidden THEN txt
    ELSE btrim(regexp_replace(regexp_replace(txt, hidden, '', 'gi'), '\s{2,}', ' ', 'g')) END
$$;

-- Whether transaction `t` shows a number of pattern `hidden` anywhere.
CREATE FUNCTION tx_shows_number(t bank_tx, hidden text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT hidden IS NOT NULL AND (t.description ~* hidden OR t.counterparty ~* hidden OR t.counter_account ~* hidden)
$$;

-- The fields of `t` that change once the numbers of pattern `hidden` are taken out; empty when none does.
CREATE FUNCTION tx_without_numbers(t bank_tx, hidden text) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN tx_shows_number(t, hidden) THEN jsonb_build_object(
    'description', without_numbers(t.description, hidden),
    'counterparty', without_numbers(t.counterparty, hidden),
    'counter_account', CASE WHEN t.counter_account ~* hidden THEN '' ELSE t.counter_account END)
  ELSE '{}'::jsonb END
$$;

-- As before, and a transaction never shows the number of an account hidden from the viewer: not as the
-- account on the other side, nor in its description or counterparty. `OFFSET 0` reads the numbers once.
CREATE OR REPLACE FUNCTION seen_tx(viewer bigint) RETURNS SETOF bank_tx
LANGUAGE sql STABLE AS $$
  SELECT t.* FROM bank_tx t CROSS JOIN (SELECT hidden_numbers(viewer) AS p OFFSET 0) h
  WHERE NOT tx_hidden_from(t.id, viewer) AND (NOT t.transfer OR tx_transfer_seen(t.transfer, t.transfer_account_id, viewer))
    AND NOT tx_shows_number(t, h.p)
  UNION ALL
  SELECT (jsonb_populate_record(t, tx_without_numbers(t, h.p))).*
  FROM bank_tx t CROSS JOIN (SELECT hidden_numbers(viewer) AS p OFFSET 0) h
  WHERE NOT tx_hidden_from(t.id, viewer) AND (NOT t.transfer OR tx_transfer_seen(t.transfer, t.transfer_account_id, viewer))
    AND tx_shows_number(t, h.p)
  UNION ALL
  SELECT (jsonb_populate_record(t, '{"transfer": false, "transfer_by": null, "transfer_account_id": null}'::jsonb
                                   || tx_without_numbers(t, h.p))).*
  FROM bank_tx t CROSS JOIN (SELECT hidden_numbers(viewer) AS p OFFSET 0) h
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
