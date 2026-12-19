-- What the price source answered for an ISIN; a null symbol is a miss, asked again after a while.
CREATE TABLE isin_symbols (
  isin       text PRIMARY KEY,
  symbol     text,
  checked_at timestamptz NOT NULL DEFAULT now()
);
