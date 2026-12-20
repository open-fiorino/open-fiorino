-- Dividends of each share, once for the whole server like its prices: the first day without the right to it and the
-- amount for one of today's shares, in the currency of the quotes (pence stay pence).
CREATE TABLE dividends (
  instrument_id bigint NOT NULL REFERENCES instruments ON DELETE CASCADE,
  date          date NOT NULL,
  amount        double precision NOT NULL CHECK (amount > 0),
  PRIMARY KEY (instrument_id, date)
);
-- Shares already stored get theirs with the next pass, which reads each of them once.
UPDATE instruments SET synced_at = NULL WHERE price_status = 'ok';

-- A payout added from a suggestion remembers the dividend it is of, so the one in a broker's file can take its place.
ALTER TABLE broker_ops ADD COLUMN ex_date date;

-- Suggested dividends the home said it did not get.
CREATE TABLE dividends_skipped (
  account_id    bigint NOT NULL REFERENCES broker_accounts ON DELETE CASCADE,
  instrument_id bigint NOT NULL REFERENCES instruments ON DELETE CASCADE,
  date          date NOT NULL,
  PRIMARY KEY (account_id, instrument_id, date)
);
CREATE INDEX dividends_skipped_instrument ON dividends_skipped (instrument_id);
