-- Connections fetch by themselves. `next_at`: the next try, null when only the person can make it work again.
ALTER TABLE bank_connections
  ADD COLUMN automatic boolean NOT NULL DEFAULT true,
  ADD COLUMN next_at timestamptz,
  -- Tries without a good one in a row, and the time of the first of them.
  ADD COLUMN failures integer NOT NULL DEFAULT 0,
  ADD COLUMN failing_since timestamptz;
UPDATE bank_connections SET next_at = now() WHERE last_error IS NULL AND fetched_at IS NOT NULL;
CREATE INDEX bank_connections_due ON bank_connections (next_at) WHERE automatic AND next_at IS NOT NULL;
