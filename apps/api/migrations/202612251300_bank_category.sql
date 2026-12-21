-- What the bank itself wrote as the category, used when nothing else knows the transaction. Not a part of the
-- fingerprint, so a file uploaded again adds nothing.
ALTER TABLE bank_tx ADD COLUMN bank_category text NOT NULL DEFAULT '',
  DROP CONSTRAINT bank_tx_category_by_check,
  ADD CONSTRAINT bank_tx_category_by_check CHECK (category_by IN ('rule', 'user', 'company', 'learned', 'bank'));
