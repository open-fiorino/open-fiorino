-- What a contract may say beyond an amount paid out at once: tranches, costs (some added to the principal), how
-- days of interest are counted, installments moved off days off work, and the installment of the contract.
ALTER TABLE loans
  ADD COLUMN signed date,
  ADD COLUMN payouts jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN costs jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN day_count text NOT NULL DEFAULT 'months' CHECK (day_count IN ('months', '30/360', 'act/365', 'act/360')),
  ADD COLUMN working_days boolean NOT NULL DEFAULT false,
  ADD COLUMN payment numeric(12, 2) CHECK (payment > 0);

-- Installments as the bank's own list has them; they win over the counted ones when payments are matched.
CREATE TABLE loan_history (
  loan_id bigint NOT NULL REFERENCES loans ON DELETE CASCADE,
  date    date NOT NULL,
  payment numeric(12, 2) NOT NULL CHECK (payment > 0),
  -- Null for the first row of a list that starts in the middle of the loan.
  principal numeric(12, 2),
  balance numeric(14, 2) NOT NULL,
  PRIMARY KEY (loan_id, date, payment)
);
