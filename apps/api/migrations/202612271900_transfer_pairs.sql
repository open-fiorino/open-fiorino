-- The other side of an own transfer, when it is in the app too: both rows point at each other, so a choice or its
-- undoing on one side holds on the other, and the list of all accounts shows the money once.
ALTER TABLE bank_tx ADD COLUMN transfer_tx_id bigint REFERENCES bank_tx ON DELETE SET NULL;
CREATE INDEX bank_tx_transfer_tx ON bank_tx (transfer_tx_id) WHERE transfer_tx_id IS NOT NULL;

-- Transfers whose both sides already name each other's account are paired: the closest day, then the older row.
DO $$
DECLARE
  o record;
  p bigint;
BEGIN
  FOR o IN SELECT id, account_id, transfer_account_id, date, amount FROM bank_tx
           WHERE transfer AND transfer_account_id IS NOT NULL AND amount < 0 ORDER BY date, id LOOP
    SELECT i.id INTO p FROM bank_tx i
    WHERE i.account_id = o.transfer_account_id AND i.amount = -o.amount AND abs(i.date - o.date) <= 3
      AND i.transfer AND i.transfer_account_id = o.account_id AND i.transfer_tx_id IS NULL
    ORDER BY abs(i.date - o.date), i.id LIMIT 1;
    IF p IS NOT NULL THEN
      UPDATE bank_tx SET transfer_tx_id = p WHERE id = o.id;
      UPDATE bank_tx SET transfer_tx_id = o.id WHERE id = p;
    END IF;
  END LOOP;
END $$;

-- A transfer with a hidden other side shows as plain spending or income, without the row it is paired with.
CREATE OR REPLACE FUNCTION changed_tx(viewer bigint) RETURNS SETOF bank_tx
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
  RETURN QUERY SELECT (jsonb_populate_record(t, '{"transfer": false, "transfer_by": null, "transfer_account_id": null,
                                                  "transfer_tx_id": null}'::jsonb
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
