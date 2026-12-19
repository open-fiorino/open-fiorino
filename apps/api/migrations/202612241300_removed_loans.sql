-- A removed loan with everything that hung on it, for a day, so removing it can be undone.
CREATE TABLE removed_loans (
  id bigint PRIMARY KEY,
  household_id bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  loan jsonb NOT NULL,
  -- Rows by table: overpayments, linked transactions, the bank's list and who sees the loan.
  rows jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
