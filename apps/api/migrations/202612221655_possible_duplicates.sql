-- A possible duplicate: an earlier transaction of the same account, day and amount from another statement or
-- typed in, not marked "osobna transakcja" and not hidden from `viewer`. Until decided it counts in no sum.
CREATE FUNCTION maybe_duplicate(tx bigint, viewer bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM bank_tx t JOIN bank_tx d
      ON d.account_id = t.account_id AND d.date = t.date AND d.amount = t.amount AND d.id < t.id
     AND d.import_id IS DISTINCT FROM t.import_id
    WHERE t.id = tx AND NOT t.not_duplicate AND NOT tx_hidden_from(d.id, viewer))
$$;

-- `seen_tx` without the possible duplicates: what sums of income and expenses count.
CREATE FUNCTION counted_tx(viewer bigint) RETURNS SETOF bank_tx
LANGUAGE sql STABLE AS $$
  SELECT t.* FROM seen_tx(viewer) t WHERE NOT maybe_duplicate(t.id, viewer)
$$;

-- `seen_tx_parts` without the parts of possible duplicates.
CREATE FUNCTION counted_tx_parts(viewer bigint)
RETURNS TABLE (tx_id bigint, account_id bigint, date date, transfer boolean, amount numeric,
               category_id bigint, pln numeric, hidden_by bigint)
LANGUAGE sql STABLE AS $$
  SELECT p.* FROM seen_tx_parts(viewer) p WHERE NOT maybe_duplicate(p.tx_id, viewer)
$$;
