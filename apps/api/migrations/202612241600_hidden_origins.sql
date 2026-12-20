-- A category rule and a regular payment remember the purchases they were made from, so a person does not see
-- the shop of a purchase hidden from them. `gone_from`: whom a purchase was hidden from when it was removed.
ALTER TABLE category_rules
  ADD COLUMN tx_ids bigint[] NOT NULL DEFAULT '{}',
  ADD COLUMN gone_from bigint[] NOT NULL DEFAULT '{}';
ALTER TABLE bills
  ADD COLUMN tx_ids bigint[] NOT NULL DEFAULT '{}',
  ADD COLUMN gone_from bigint[] NOT NULL DEFAULT '{}';

-- Whether something made from purchases `txs` is hidden from `viewer`: any of them is, or was when it went.
CREATE FUNCTION origin_hidden_from(txs bigint[], gone_from bigint[], viewer bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM unnest(txs) AS x
                 WHERE tx_hidden_from(x, viewer)
                    OR viewer = ANY (gone_from) AND NOT EXISTS (SELECT 1 FROM bank_tx t WHERE t.id = x))
$$;

-- Whether something made from purchases `txs` is hidden from anybody.
CREATE FUNCTION origin_hidden(txs bigint[], gone_from bigint[]) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT gone_from <> '{}' OR EXISTS (SELECT 1 FROM tx_hidden h WHERE h.tx_id = ANY (txs)
                                        AND (h.until IS NULL OR h.until > current_date))
$$;

-- The ids have no foreign key: a removed account may come back with the same transactions.
CREATE FUNCTION keep_gone_from() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE people bigint[];
BEGIN
  SELECT array_agg(user_id) INTO people FROM tx_hidden
    WHERE tx_id = OLD.id AND (until IS NULL OR until > current_date);
  IF people IS NOT NULL THEN
    UPDATE category_rules SET gone_from = gone_from || people WHERE OLD.id = ANY (tx_ids);
    UPDATE bills SET gone_from = gone_from || people WHERE OLD.id = ANY (tx_ids);
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER bank_tx_gone BEFORE DELETE ON bank_tx FOR EACH ROW EXECUTE FUNCTION keep_gone_from();
