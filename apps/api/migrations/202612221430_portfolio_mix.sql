-- Kind of an instrument as the price source reports it; NULL while it is not known.
ALTER TABLE instruments ADD COLUMN kind text CHECK (kind IN ('stock', 'fund'));

-- Asset class and region typed in by the household, over what the source says.
CREATE TABLE instrument_notes (
  household_id  bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  instrument_id bigint NOT NULL REFERENCES instruments ON DELETE CASCADE,
  asset_class   text CHECK (asset_class IN ('stock', 'fund', 'bond')),
  region        text CHECK (region IN ('pl', 'us', 'eu', 'em', 'world', 'other')),
  PRIMARY KEY (household_id, instrument_id)
);

-- The household's plan in whole percent and the fund the portfolio is compared with.
CREATE TABLE portfolio_plans (
  household_id bigint PRIMARY KEY REFERENCES households ON DELETE CASCADE,
  stock        smallint CHECK (stock BETWEEN 0 AND 100),
  fund         smallint CHECK (fund BETWEEN 0 AND 100),
  bond         smallint CHECK (bond BETWEEN 0 AND 100),
  cash         smallint CHECK (cash BETWEEN 0 AND 100),
  benchmark_id bigint REFERENCES instruments ON DELETE SET NULL,
  CHECK (
    (stock IS NULL AND fund IS NULL AND bond IS NULL AND cash IS NULL)
    OR stock + fund + bond + cash = 100
  )
);

-- The default market: Vanguard FTSE All-World on Xetra.
INSERT INTO instruments (symbol, name, kind) VALUES ('VWCE.DE', 'Vanguard FTSE All-World', 'fund')
ON CONFLICT (symbol) DO NOTHING;
