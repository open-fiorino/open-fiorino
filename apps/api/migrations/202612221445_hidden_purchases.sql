-- A purchase hidden by `hidden_by` from person `user_id`, until the day `until` (null: until shown by hand).
CREATE TABLE tx_hidden (
  tx_id      bigint NOT NULL REFERENCES bank_tx ON DELETE CASCADE,
  user_id    bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  hidden_by  bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  until      date,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tx_id, user_id),
  CHECK (user_id <> hidden_by)
);
CREATE INDEX tx_hidden_user ON tx_hidden (user_id);
CREATE INDEX tx_hidden_by ON tx_hidden (hidden_by);

-- "Hide new purchases of a category": one per person, from the people in `hidden_from`, for `days` after the purchase.
CREATE TABLE hide_rules (
  user_id     bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  category_id bigint NOT NULL REFERENCES categories ON DELETE CASCADE,
  hidden_from bigint[] NOT NULL,
  days        integer CHECK (days > 0)
);

-- Whether transaction `tx` is hidden from person `viewer` today.
CREATE FUNCTION tx_hidden_from(tx bigint, viewer bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM tx_hidden h
                 WHERE h.tx_id = tx AND h.user_id = viewer AND (h.until IS NULL OR h.until > current_date))
$$;

-- Id of a "Wydatki osobiste" row: negative and built from its group only, so it tells nothing about the purchases.
CREATE FUNCTION personal_row_id(account bigint, hidden_by bigint, month date, transfer boolean) RETURNS bigint
LANGUAGE sql IMMUTABLE AS $$
  SELECT -(hashtextextended(account || ':' || hidden_by || ':' || month || ':' || transfer, 0) & 9223372036854775807) - 1
$$;

-- Bank transactions as `viewer` sees them: purchases hidden from them become one row per account, person
-- who hid them and month, dated the 1st, without a description, counterparty or category (source 'personal',
-- fingerprint 'personal:<id of the person who hid them>').
CREATE FUNCTION seen_tx(viewer bigint) RETURNS SETOF bank_tx
LANGUAGE sql STABLE AS $$
  SELECT t.* FROM bank_tx t WHERE NOT tx_hidden_from(t.id, viewer)
  UNION ALL
  SELECT (jsonb_populate_record(NULL::bank_tx, jsonb_build_object(
    'id', personal_row_id(t.account_id, h.hidden_by, date_trunc('month', t.date)::date, t.transfer), 'account_id', t.account_id, 'source', 'personal', 'fingerprint', 'personal:' || h.hidden_by,
    'occurrence', 1, 'date', date_trunc('month', t.date)::date, 'amount', sum(t.amount),
    'description', 'Wydatki osobiste: ' || u.name, 'counterparty', '', 'counter_account', '',
    'transfer', t.transfer, 'note', '', 'tags', '{}'::text[], 'not_duplicate', true, 'created_at', now()))).*
  FROM bank_tx t JOIN tx_hidden h ON h.tx_id = t.id AND h.user_id = viewer
    AND (h.until IS NULL OR h.until > current_date)
  JOIN users u ON u.id = h.hidden_by
  GROUP BY t.account_id, h.hidden_by, u.name, date_trunc('month', t.date), t.transfer
$$;

-- `bank_tx_parts` as `viewer` sees them: purchases hidden from them count as one part without a category per
-- account, person who hid them (`hidden_by`) and month, dated the 1st.
CREATE FUNCTION seen_tx_parts(viewer bigint)
RETURNS TABLE (tx_id bigint, account_id bigint, date date, transfer boolean, amount numeric,
               category_id bigint, pln numeric, hidden_by bigint)
LANGUAGE sql STABLE AS $$
  SELECT p.tx_id, p.account_id, p.date, p.transfer, p.amount, p.category_id, p.pln, NULL::bigint
  FROM bank_tx_parts p WHERE NOT tx_hidden_from(p.tx_id, viewer)
  UNION ALL
  SELECT personal_row_id(t.account_id, h.hidden_by, date_trunc('month', t.date)::date, t.transfer), t.account_id, date_trunc('month', t.date)::date, t.transfer, sum(t.amount), NULL::bigint,
         sum(pln(t)), h.hidden_by
  FROM bank_tx t JOIN tx_hidden h ON h.tx_id = t.id AND h.user_id = viewer
    AND (h.until IS NULL OR h.until > current_date)
  GROUP BY t.account_id, h.hidden_by, date_trunc('month', t.date), t.transfer
$$;
