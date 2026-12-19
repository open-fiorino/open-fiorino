-- Who repays a loan, the account and day its installment is collected from, and the envelope it comes out of.
ALTER TABLE loans
  ADD COLUMN payer_id    bigint REFERENCES users ON DELETE SET NULL,
  ADD COLUMN payer_joint boolean NOT NULL DEFAULT false,
  ADD COLUMN account_id  bigint REFERENCES bank_accounts ON DELETE SET NULL,
  ADD COLUMN due_day     smallint CHECK (due_day BETWEEN 1 AND 31),
  ADD COLUMN envelope_id bigint REFERENCES envelopes ON DELETE SET NULL,
  ADD CHECK (NOT (payer_joint AND payer_id IS NOT NULL));

-- A person's decision on the installment of one month: this transaction paid it, or none did (tx_id null).
CREATE TABLE loan_payments (
  loan_id bigint NOT NULL REFERENCES loans ON DELETE CASCADE,
  month   date NOT NULL CHECK (extract(day FROM month) = 1),
  tx_id   bigint REFERENCES bank_tx ON DELETE CASCADE,
  PRIMARY KEY (loan_id, month)
);
CREATE UNIQUE INDEX loan_payments_tx ON loan_payments (tx_id) WHERE tx_id IS NOT NULL;
