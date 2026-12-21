-- Where share prices come from is a choice of whoever runs the server. A server that had people before this keeps
-- Yahoo Finance; a new one starts with no source. PRICE_SOURCE wins over this row.
CREATE TABLE server_facts (
  name  text PRIMARY KEY,
  value text NOT NULL
);
INSERT INTO server_facts
  SELECT 'price_source', CASE WHEN EXISTS (SELECT 1 FROM users) THEN 'yahoo' ELSE 'off' END;

DROP FUNCTION instruments_of(bigint);
DROP FUNCTION instrument_of(bigint, bigint);
ALTER TABLE instruments RENAME COLUMN yahoo_symbol TO source_symbol;
ALTER TABLE instruments DROP CONSTRAINT instruments_price_status_check;
-- plan: the plan at the source does not cover it; waiting: for the limit of the source to renew; off: no source.
ALTER TABLE instruments
  ADD CONSTRAINT instruments_price_status_check
    CHECK (price_status IN ('pending', 'ok', 'missing', 'error', 'plan', 'waiting', 'off')),
  -- The source whose way of writing symbols `source_symbol` follows.
  ADD COLUMN symbol_of text,
  -- The source the stored prices came from.
  ADD COLUMN price_source text,
  -- When splits and dividends were last asked for; a source with a limit is asked for them more rarely.
  ADD COLUMN events_at timestamptz;
UPDATE instruments SET symbol_of = 'yahoo' WHERE source_symbol IS NOT NULL AND isin IS NULL;
UPDATE instruments i SET price_source = CASE WHEN percent THEN 'gpw' ELSE 'yahoo' END
  WHERE EXISTS (SELECT 1 FROM prices p WHERE p.instrument_id = i.id);

-- Prices a home typed in, in the major unit of `currency` and as they were that day, so before any later split. They
-- fill days the source has no price for.
CREATE TABLE typed_prices (
  household_id  bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  instrument_id bigint NOT NULL REFERENCES instruments ON DELETE CASCADE,
  date          date NOT NULL,
  price         numeric(20, 6) NOT NULL CHECK (price > 0),
  currency      text NOT NULL,
  PRIMARY KEY (household_id, instrument_id, date)
);
CREATE INDEX typed_prices_instrument ON typed_prices (instrument_id);

CREATE FUNCTION instruments_of(home bigint)
RETURNS TABLE (id bigint, symbol text, name text, kind text, currency text, source_symbol text, price_status text,
               source_id bigint, percent boolean, price_source text)
LANGUAGE sql STABLE AS $$
  SELECT i.id, i.symbol, coalesce(n.name, nullif(i.name, i.symbol), nullif(s.name, s.symbol), ltrim(i.symbol, '=')),
         coalesce(s.kind, i.kind), coalesce(s.currency, i.currency),
         CASE WHEN s.id IS NULL THEN i.source_symbol WHEN s.isin IS NULL THEN s.source_symbol END,
         coalesce(s.price_status, i.price_status), coalesce(s.id, i.id), coalesce(s.percent, i.percent),
         CASE WHEN s.id IS NULL THEN i.price_source ELSE s.price_source END
  FROM instruments i
  LEFT JOIN instrument_notes n ON n.instrument_id = i.id AND n.household_id = home
  LEFT JOIN instruments s ON s.id = n.source_id
$$;
CREATE FUNCTION instrument_of(home bigint, instrument bigint)
RETURNS TABLE (id bigint, symbol text, name text, kind text, currency text, source_symbol text, price_status text,
               source_id bigint, percent boolean, price_source text)
LANGUAGE sql STABLE ROWS 1 AS $$
  SELECT i.id, i.symbol, coalesce(n.name, nullif(i.name, i.symbol), nullif(s.name, s.symbol), ltrim(i.symbol, '=')),
         coalesce(s.kind, i.kind), coalesce(s.currency, i.currency),
         CASE WHEN s.id IS NULL THEN i.source_symbol WHEN s.isin IS NULL THEN s.source_symbol END,
         coalesce(s.price_status, i.price_status), coalesce(s.id, i.id), coalesce(s.percent, i.percent),
         CASE WHEN s.id IS NULL THEN i.price_source ELSE s.price_source END
  FROM instruments i
  LEFT JOIN instrument_notes n ON n.instrument_id = i.id AND n.household_id = home
  LEFT JOIN instruments s ON s.id = n.source_id
  WHERE i.id = instrument
$$;
