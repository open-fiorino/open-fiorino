ALTER TABLE imports
  ADD COLUMN closing_balance numeric(18, 2),
  ADD COLUMN closing_date date;

ALTER TABLE bank_accounts
  ADD COLUMN manual_balance numeric(18, 2),
  ADD COLUMN manual_date date,
  ADD COLUMN manual_at timestamptz;
UPDATE bank_accounts SET manual_balance = balance, manual_date = balance_date, manual_at = now()
WHERE balance_source = 'manual';

ALTER TABLE households ADD COLUMN bank_ready boolean NOT NULL DEFAULT false;
UPDATE households h SET bank_ready = true WHERE EXISTS (SELECT 1 FROM category_rules r WHERE r.household_id = h.id);
