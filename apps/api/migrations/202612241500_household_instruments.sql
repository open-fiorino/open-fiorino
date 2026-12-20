-- Tickers and quotes are shared by the whole server; what a household says about them is not. Its own price
-- source, the name from its file and the ISIN from its file now stand in `instrument_notes`.
--
-- A row of `instruments` whose symbol starts with `=` is a source only: `=CDR.WA` for a symbol of Yahoo Finance
-- picked by hand, `=ABC0628.PL|PLABC0000011` for a listed bond asked for by an ISIN. Nobody holds such a row, but
-- households point at it, so its quotes are fetched once.
ALTER TABLE instruments
  ADD COLUMN isin text,
  -- Closes are percent of the nominal value, which each household counts from what it paid.
  ADD COLUMN percent boolean NOT NULL DEFAULT false;
ALTER TABLE instrument_notes
  ADD COLUMN name text,
  ADD COLUMN source_id bigint REFERENCES instruments ON DELETE SET NULL;
CREATE INDEX instrument_notes_source ON instrument_notes (source_id) WHERE source_id IS NOT NULL;

-- Instruments as one household sees them.
CREATE FUNCTION instruments_of(home bigint)
RETURNS TABLE (id bigint, symbol text, name text, kind text, currency text, yahoo_symbol text, price_status text,
               source_id bigint, percent boolean)
LANGUAGE sql STABLE AS $$
  SELECT i.id, i.symbol, coalesce(n.name, nullif(i.name, i.symbol), nullif(s.name, s.symbol), ltrim(i.symbol, '=')),
         coalesce(s.kind, i.kind), coalesce(s.currency, i.currency),
         CASE WHEN s.id IS NULL THEN i.yahoo_symbol WHEN s.isin IS NULL THEN s.yahoo_symbol END,
         coalesce(s.price_status, i.price_status), coalesce(s.id, i.id), coalesce(s.percent, i.percent)
  FROM instruments i
  LEFT JOIN instrument_notes n ON n.instrument_id = i.id AND n.household_id = home
  LEFT JOIN instruments s ON s.id = n.source_id
$$;

CREATE TEMP TABLE held ON COMMIT DROP AS
  SELECT DISTINCT a.household_id, o.instrument_id
  FROM broker_ops o JOIN broker_accounts a ON a.id = o.account_id WHERE o.instrument_id IS NOT NULL;

-- 1. A price source changed by hand stays with every household that holds the share or compares with it.
CREATE TEMP TABLE changed ON COMMIT DROP AS
  SELECT i.id, '=' || upper(i.yahoo_symbol) AS source FROM instruments i
  WHERE i.yahoo_symbol IS NOT NULL AND i.symbol <> upper(i.yahoo_symbol);
INSERT INTO instruments (symbol, name, currency, yahoo_symbol, price_status, prices_from, synced_at, kind)
  SELECT DISTINCT ON (c.source) c.source, c.source, i.currency, i.yahoo_symbol, i.price_status, i.prices_from,
         i.synced_at, i.kind
  FROM changed c JOIN instruments i ON i.id = c.id ORDER BY c.source, i.synced_at DESC NULLS LAST;
INSERT INTO prices (instrument_id, date, close)
  SELECT s.id, p.date, p.close FROM changed c JOIN instruments s ON s.symbol = c.source
  JOIN prices p ON p.instrument_id = c.id ON CONFLICT DO NOTHING;
INSERT INTO splits (instrument_id, date, ratio)
  SELECT s.id, p.date, p.ratio FROM changed c JOIN instruments s ON s.symbol = c.source
  JOIN splits p ON p.instrument_id = c.id ON CONFLICT DO NOTHING;
INSERT INTO instrument_notes (household_id, instrument_id, source_id)
  SELECT x.household_id, c.id, s.id FROM changed c JOIN instruments s ON s.symbol = c.source
  JOIN (SELECT household_id, instrument_id FROM held
        UNION SELECT household_id, benchmark_id FROM portfolio_plans) x ON x.instrument_id = c.id
  ON CONFLICT (household_id, instrument_id) DO UPDATE SET source_id = excluded.source_id;
DELETE FROM prices WHERE instrument_id IN (SELECT id FROM changed);
DELETE FROM splits WHERE instrument_id IN (SELECT id FROM changed);
UPDATE instruments SET yahoo_symbol = NULL, currency = NULL, kind = NULL, price_status = 'pending',
       prices_from = NULL, synced_at = NULL
  WHERE id IN (SELECT id FROM changed);

-- 2. Nothing says whether a name came from a file or from the price source, so households keep the ones they see
-- and the shared ones come again with the next quotes. Names of treasury bonds follow from their symbols.
INSERT INTO instrument_notes (household_id, instrument_id, name)
  SELECT h.household_id, i.id, i.name FROM held h JOIN instruments i ON i.id = h.instrument_id
  WHERE i.name <> i.symbol AND i.symbol NOT LIKE '%@%'
  ON CONFLICT (household_id, instrument_id) DO UPDATE SET name = excluded.name;
UPDATE instruments SET name = symbol WHERE name <> symbol AND symbol NOT LIKE '%@%';

-- 3. An ISIN of a listed bond came from a file: it goes to the households that hold the bond.
CREATE TEMP TABLE bonds ON COMMIT DROP AS
  SELECT s.isin, i.id, i.symbol, '=' || i.symbol || '|' || s.isin AS source
  FROM isin_symbols s JOIN instruments i ON i.symbol = s.symbol
  WHERE s.symbol ~ '^[A-Z0-9]{2,3}(0[1-9]|1[0-2])\d{2}\.(PL|WA)$';
INSERT INTO instruments (symbol, name, currency, yahoo_symbol, isin, price_status, prices_from, synced_at, kind)
  SELECT b.source, b.source, i.currency, i.symbol, b.isin, i.price_status, i.prices_from, i.synced_at, i.kind
  FROM bonds b JOIN instruments i ON i.id = b.id;
INSERT INTO prices (instrument_id, date, close)
  SELECT s.id, p.date, p.close FROM bonds b JOIN instruments s ON s.symbol = b.source
  JOIN prices p ON p.instrument_id = b.id;
INSERT INTO instrument_notes AS n (household_id, instrument_id, source_id)
  SELECT DISTINCT ON (h.household_id, b.id) h.household_id, b.id, s.id
  FROM bonds b JOIN instruments s ON s.symbol = b.source JOIN held h ON h.instrument_id = b.id
  ORDER BY h.household_id, b.id, b.isin
  ON CONFLICT (household_id, instrument_id) DO UPDATE SET source_id = coalesce(n.source_id, excluded.source_id);
DELETE FROM prices WHERE instrument_id IN (SELECT id FROM bonds);
UPDATE instruments SET price_status = 'pending', synced_at = NULL WHERE id IN (SELECT id FROM bonds);
DELETE FROM isin_symbols WHERE symbol ~ '^[A-Z0-9]{2,3}(0[1-9]|1[0-2])\d{2}\.(PL|WA)$';
