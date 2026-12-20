-- The time of a screen must not grow with the number of homes on the server. Who sees what stays exactly the same;
-- `e2e/fast-sums.spec.ts` compares these functions with the earlier ones.

-- Pairs of equal transactions are found in the index alone, already in order. It also does the work of `bank_tx_account`.
CREATE INDEX bank_tx_order ON bank_tx (account_id, date, amount, id) INCLUDE (import_id, not_duplicate);
DROP INDEX bank_tx_same;
DROP INDEX bank_tx_account;
-- No question about tags can use it.
DROP INDEX bank_tx_tags;
CREATE INDEX bank_tx_partner ON bank_tx (account_id, transfer_account_id) WHERE transfer_account_id IS NOT NULL;

-- Rows found by the home or person they belong to, also when one of these is removed and its rows go with it.
CREATE INDEX imports_household ON imports (household_id, created_at);
CREATE INDEX imports_user ON imports (user_id, created_at);
CREATE INDEX imports_bank_account ON imports (bank_account_id) WHERE bank_account_id IS NOT NULL;
CREATE INDEX imports_broker_account ON imports (broker_account_id) WHERE broker_account_id IS NOT NULL;
CREATE INDEX bank_tx_import ON bank_tx (import_id) WHERE import_id IS NOT NULL;
CREATE INDEX bank_tx_category ON bank_tx (category_id) WHERE category_id IS NOT NULL;
CREATE INDEX bank_tx_splits_category ON bank_tx_splits (category_id);
CREATE INDEX broker_ops_import ON broker_ops (import_id) WHERE import_id IS NOT NULL;
CREATE INDEX categories_user ON categories (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX category_rules_category ON category_rules (category_id);
CREATE INDEX badge_months_user ON badge_months (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX badge_deeds_household ON badge_deeds (household_id);
CREATE INDEX bank_accounts_user ON bank_accounts (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX broker_accounts_user ON broker_accounts (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX loans_account ON loans (account_id) WHERE account_id IS NOT NULL;
CREATE INDEX loans_envelope ON loans (envelope_id) WHERE envelope_id IS NOT NULL;
CREATE INDEX loans_payer ON loans (payer_id) WHERE payer_id IS NOT NULL;
CREATE INDEX bills_category ON bills (category_id) WHERE category_id IS NOT NULL;
CREATE INDEX envelopes_user ON envelopes (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX jars_user ON jars (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX jars_created_by ON jars (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX jar_deposits_user ON jar_deposits (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX api_tokens_user ON api_tokens (user_id);
CREATE INDEX businesses_user ON businesses (user_id);
CREATE INDEX account_access_bank_account ON account_access (bank_account_id) WHERE bank_account_id IS NOT NULL;
CREATE INDEX account_access_broker_account ON account_access (broker_account_id) WHERE broker_account_id IS NOT NULL;
CREATE INDEX account_access_loan_id ON account_access (loan_id) WHERE loan_id IS NOT NULL;
CREATE INDEX instrument_notes_instrument ON instrument_notes (instrument_id);
CREATE INDEX portfolio_plans_benchmark ON portfolio_plans (benchmark_id) WHERE benchmark_id IS NOT NULL;
CREATE INDEX invites_created_by ON invites (created_by);
CREATE INDEX invites_used_by ON invites (used_by) WHERE used_by IS NOT NULL;
CREATE INDEX app_invites_used_by ON app_invites (used_by) WHERE used_by IS NOT NULL;
CREATE INDEX feedback_votes_user ON feedback_votes (user_id);
CREATE INDEX hide_rules_category ON hide_rules (category_id);
CREATE INDEX removed_things_household ON removed_things (household_id);
CREATE INDEX removed_things_user ON removed_things (user_id);

-- Accounts of the home whose existence `viewer` knows of; `levelOf` in `common/access.ts` is the same rule.
CREATE FUNCTION seen_accounts(viewer bigint) RETURNS SETOF bigint
LANGUAGE sql STABLE ROWS 10 AS $$
  SELECT a.id FROM users u
  JOIN bank_accounts a ON a.household_id = u.household_id
  LEFT JOIN account_access l ON l.bank_account_id = a.id AND l.user_id = viewer
  WHERE u.id = viewer AND (
    a.user_id = viewer
    OR CASE WHEN u.role = 'child' THEN coalesce(l.level, 'hidden') <> 'hidden'
            ELSE a.user_id IS NULL OR coalesce(l.level, 'full') <> 'hidden' END)
$$;

CREATE OR REPLACE FUNCTION bank_account_seen(account bigint, viewer bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM seen_accounts(viewer) s WHERE s = account)
$$;

-- Accounts of the home in zloty: their amounts need no rate.
CREATE FUNCTION zloty_accounts(viewer bigint) RETURNS SETOF bigint
LANGUAGE sql STABLE ROWS 10 AS $$
  SELECT a.id FROM users u JOIN bank_accounts a ON a.household_id = u.household_id
  WHERE u.id = viewer AND a.currency = 'PLN'
$$;

ALTER FUNCTION home_accounts(bigint) ROWS 10;
ALTER FUNCTION hidden_tx(bigint) ROWS 10;
ALTER FUNCTION possible_duplicates(bigint) ROWS 10;

CREATE OR REPLACE FUNCTION hidden_numbers(viewer bigint) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT '(PL[\s-]*)?(' || string_agg(DISTINCT regexp_replace(a.number, '(\d)(?=\d)', '\1[\s-]*', 'g'), '|') || ')'
  FROM bank_accounts a
  WHERE a.id = ANY (ARRAY(SELECT h FROM home_accounts(viewer) h)) AND a.number ~ '^\d{10,}$'
    AND a.id <> ALL (ARRAY(SELECT s FROM seen_accounts(viewer) s))
    AND NOT EXISTS (SELECT 1 FROM bank_accounts o
                    WHERE o.number = a.number AND o.id = ANY (ARRAY(SELECT s FROM seen_accounts(viewer) s)))
$$;

-- Transactions `viewer` sees other than they are stored: without the number of an account hidden from them, an own
-- transfer with a hidden other side, and hidden purchases as one row a month. Most people have none, so this is kept
-- apart: written into every query, these parts took Postgres longer to plan than to run.
CREATE FUNCTION changed_tx(viewer bigint) RETURNS SETOF bank_tx
LANGUAGE plpgsql STABLE ROWS 10 AS $$
DECLARE
  numbers text := hidden_numbers(viewer);
  home bigint[] := ARRAY(SELECT x FROM home_accounts(viewer) x);
  seen bigint[] := ARRAY(SELECT x FROM seen_accounts(viewer) x);
  hidden bigint[] := ARRAY(SELECT x FROM hidden_tx(viewer) x);
BEGIN
  IF numbers IS NOT NULL THEN
    RETURN QUERY SELECT (jsonb_populate_record(t, tx_without_numbers(t, numbers))).*
      FROM bank_tx t WHERE t.account_id = ANY (home) AND t.id <> ALL (hidden)
        AND (NOT t.transfer OR t.transfer_account_id IS NULL OR t.transfer_account_id = ANY (seen))
        AND tx_shows_number(t, numbers);
  END IF;
  RETURN QUERY SELECT (jsonb_populate_record(t, '{"transfer": false, "transfer_by": null, "transfer_account_id": null}'::jsonb
                                                || tx_without_numbers(t, numbers))).*
    FROM bank_tx t WHERE t.account_id = ANY (home) AND t.id <> ALL (hidden)
      AND t.transfer AND t.transfer_account_id IS NOT NULL AND t.transfer_account_id <> ALL (seen);
  IF hidden <> '{}' THEN
    RETURN QUERY SELECT (jsonb_populate_record(NULL::bank_tx, jsonb_build_object(
        'id', personal_row_id(x.account_id, x.hidden_by, x.month, x.transfer), 'account_id', x.account_id,
        'source', 'personal', 'fingerprint', 'personal:' || x.hidden_by, 'occurrence', 1, 'date', x.month,
        'amount', sum(x.amount), 'description', 'Wydatki osobiste: ' || u.name, 'counterparty', '',
        'counter_account', '', 'transfer', x.transfer, 'note', '', 'tags', '{}'::text[], 'not_duplicate', true,
        'created_at', now()))).*
      FROM (SELECT t.account_id, h.hidden_by, date_trunc('month', t.date)::date AS month, t.amount,
                   t.transfer AND (t.transfer_account_id IS NULL OR t.transfer_account_id = ANY (seen)) AS transfer
            FROM tx_hidden h JOIN bank_tx t ON t.id = h.tx_id
            WHERE h.user_id = viewer AND h.tx_id = ANY (hidden) AND t.account_id = ANY (home)) x
      JOIN users u ON u.id = x.hidden_by
      GROUP BY x.account_id, x.hidden_by, x.month, x.transfer, u.name;
  END IF;
END $$;

-- What is the same for every row (the accounts, the hidden purchases, the numbers) is found once, before the rows.
CREATE OR REPLACE FUNCTION seen_tx(viewer bigint) RETURNS SETOF bank_tx
LANGUAGE sql STABLE AS $$
  SELECT t.* FROM bank_tx t CROSS JOIN (SELECT (SELECT hidden_numbers(viewer)) AS p OFFSET 0) h
  WHERE t.account_id = ANY (ARRAY(SELECT x FROM home_accounts(viewer) x))
    AND t.id <> ALL (ARRAY(SELECT x FROM hidden_tx(viewer) x))
    AND (NOT t.transfer OR t.transfer_account_id IS NULL
         OR t.transfer_account_id = ANY (ARRAY(SELECT x FROM seen_accounts(viewer) x)))
    AND NOT tx_shows_number(t, h.p)
  UNION ALL
  SELECT * FROM changed_tx(viewer)
$$;

-- An amount in zloty needs no rate, and the currency is read once per account instead of once per transaction.
CREATE OR REPLACE VIEW bank_tx_parts AS
  SELECT t.id AS tx_id, t.account_id, t.date, t.transfer, t.amount, t.category_id,
         CASE WHEN a.currency = 'PLN' THEN t.amount ELSE round(t.amount * fx_rate(a.currency, t.date)::numeric, 2) END AS pln,
         t.transfer_account_id
  FROM bank_tx t JOIN bank_accounts a ON a.id = t.account_id
  WHERE NOT EXISTS (SELECT 1 FROM bank_tx_splits s WHERE s.tx_id = t.id)
  UNION ALL
  SELECT t.id, t.account_id, t.date, t.transfer, s.amount, s.category_id,
         CASE WHEN a.currency = 'PLN' THEN s.amount ELSE round(s.amount * fx_rate(a.currency, t.date)::numeric, 2) END,
         t.transfer_account_id
  FROM bank_tx_splits s JOIN bank_tx t ON t.id = s.tx_id JOIN bank_accounts a ON a.id = t.account_id;

CREATE OR REPLACE FUNCTION seen_tx_parts(viewer bigint)
RETURNS TABLE (tx_id bigint, account_id bigint, date date, transfer boolean, amount numeric,
               category_id bigint, pln numeric, hidden_by bigint)
LANGUAGE sql STABLE AS $$
  SELECT p.tx_id, p.account_id, p.date,
         p.transfer AND (p.transfer_account_id IS NULL
                         OR p.transfer_account_id = ANY (ARRAY(SELECT x FROM seen_accounts(viewer) x))), p.amount,
         p.category_id, p.pln, NULL::bigint
  FROM bank_tx_parts p
  WHERE p.account_id = ANY (ARRAY(SELECT x FROM home_accounts(viewer) x))
    AND p.tx_id <> ALL (ARRAY(SELECT x FROM hidden_tx(viewer) x))
  UNION ALL
  SELECT personal_row_id(t.account_id, h.hidden_by, date_trunc('month', t.date)::date, tx_transfer_seen(t.transfer, t.transfer_account_id, viewer)), t.account_id, date_trunc('month', t.date)::date, tx_transfer_seen(t.transfer, t.transfer_account_id, viewer), sum(t.amount), NULL::bigint,
         sum(pln(t)), h.hidden_by
  FROM tx_hidden h JOIN bank_tx t ON t.id = h.tx_id
  WHERE h.user_id = viewer AND (h.until IS NULL OR h.until > current_date)
    AND t.account_id = ANY (ARRAY(SELECT x FROM home_accounts(viewer) x))
  GROUP BY t.account_id, h.hidden_by, date_trunc('month', t.date), tx_transfer_seen(t.transfer, t.transfer_account_id, viewer)
$$;

CREATE OR REPLACE FUNCTION possible_duplicates(viewer bigint) RETURNS SETOF bigint
LANGUAGE sql STABLE ROWS 10 AS $$
  SELECT x.id FROM (
    SELECT t.id, t.not_duplicate, coalesce(t.import_id, 0) AS source,
           min(coalesce(t.import_id, 0)) FILTER (WHERE t.id <> ALL (ARRAY(SELECT h FROM hidden_tx(viewer) h))) OVER earlier AS low,
           max(coalesce(t.import_id, 0)) FILTER (WHERE t.id <> ALL (ARRAY(SELECT h FROM hidden_tx(viewer) h))) OVER earlier AS high
    FROM bank_tx t WHERE t.account_id = ANY (ARRAY(SELECT a FROM home_accounts(viewer) a))
    WINDOW earlier AS (PARTITION BY t.account_id, t.date, t.amount ORDER BY t.id
                       ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)
  ) x WHERE NOT x.not_duplicate AND (x.low <> x.source OR x.high <> x.source)
$$;

-- One instrument as `home` sees it. The planner reads one row for it, where `instruments_of` made it read all of them.
CREATE FUNCTION instrument_of(home bigint, instrument bigint)
RETURNS TABLE (id bigint, symbol text, name text, kind text, currency text, yahoo_symbol text, price_status text,
               source_id bigint, percent boolean)
LANGUAGE sql STABLE ROWS 1 AS $$
  SELECT i.id, i.symbol, coalesce(n.name, nullif(i.name, i.symbol), nullif(s.name, s.symbol), ltrim(i.symbol, '=')),
         coalesce(s.kind, i.kind), coalesce(s.currency, i.currency),
         CASE WHEN s.id IS NULL THEN i.yahoo_symbol WHEN s.isin IS NULL THEN s.yahoo_symbol END,
         coalesce(s.price_status, i.price_status), coalesce(s.id, i.id), coalesce(s.percent, i.percent)
  FROM instruments i
  LEFT JOIN instrument_notes n ON n.instrument_id = i.id AND n.household_id = home
  LEFT JOIN instruments s ON s.id = n.source_id
  WHERE i.id = instrument
$$;
