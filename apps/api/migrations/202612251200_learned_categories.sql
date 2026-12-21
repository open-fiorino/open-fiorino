-- New transactions of a shop take the category last chosen for it by hand.
ALTER TABLE bank_tx DROP CONSTRAINT bank_tx_category_by_check,
  ADD CONSTRAINT bank_tx_category_by_check CHECK (category_by IN ('rule', 'user', 'company', 'learned')),
  -- When a person chose the category; empty for a choice that says nothing about the next purchase.
  ADD COLUMN chosen_at timestamptz;
UPDATE bank_tx SET chosen_at = created_at WHERE category_by = 'user' AND category_id IS NOT NULL;
CREATE INDEX bank_tx_chosen ON bank_tx (account_id, chosen_at DESC) WHERE chosen_at IS NOT NULL;
