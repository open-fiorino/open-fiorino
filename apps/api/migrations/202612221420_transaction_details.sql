ALTER TABLE bank_tx
  ADD COLUMN note text NOT NULL DEFAULT '',
  ADD COLUMN tags text[] NOT NULL DEFAULT '{}',
  ADD COLUMN not_duplicate boolean NOT NULL DEFAULT false;
CREATE INDEX bank_tx_tags ON bank_tx USING gin (tags);
CREATE INDEX bank_tx_same ON bank_tx (account_id, date, amount);

CREATE TABLE bank_tx_splits (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tx_id       bigint NOT NULL REFERENCES bank_tx ON DELETE CASCADE,
  category_id bigint NOT NULL REFERENCES categories ON DELETE CASCADE,
  amount      numeric(18, 2) NOT NULL CHECK (amount <> 0)
);
CREATE INDEX bank_tx_splits_tx ON bank_tx_splits (tx_id);

-- Rows of a statement removed by hand; a new upload of the same file does not bring them back.
CREATE TABLE bank_tx_removed (
  account_id  bigint NOT NULL REFERENCES bank_accounts ON DELETE CASCADE,
  fingerprint text NOT NULL,
  occurrence  integer NOT NULL,
  PRIMARY KEY (account_id, fingerprint, occurrence)
);

-- What sums by category count: a transaction whole, or each part of its split.
CREATE VIEW bank_tx_parts AS
SELECT t.id AS tx_id, t.account_id, t.date, t.transfer, t.amount, t.category_id, pln(t) AS pln
FROM bank_tx t WHERE NOT EXISTS (SELECT 1 FROM bank_tx_splits s WHERE s.tx_id = t.id)
UNION ALL
SELECT t.id, t.account_id, t.date, t.transfer, s.amount, s.category_id,
       round(s.amount * fx_rate(a.currency, t.date)::numeric, 2)
FROM bank_tx_splits s JOIN bank_tx t ON t.id = s.tx_id JOIN bank_accounts a ON a.id = t.account_id;
