-- A removed loan or account with everything that hung on it, for a day, so removing it can be undone.
CREATE TABLE removed_things (
  kind text NOT NULL CHECK (kind IN ('loans', 'bank_accounts', 'broker_accounts')),
  id bigint NOT NULL,
  household_id bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  -- Rows by table, the thing itself among them.
  rows jsonb NOT NULL,
  -- Rows that stay and only lost their link: `[{"table", "column", "id"}]`.
  links jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, id)
);
INSERT INTO removed_things (kind, id, household_id, user_id, rows, created_at)
  SELECT 'loans', id, household_id, user_id, rows || jsonb_build_object('loans', jsonb_build_array(loan)), created_at
  FROM removed_loans;
DROP TABLE removed_loans;
