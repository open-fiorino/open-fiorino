-- What saving pays today, the newest known: `deposit` for a new bank deposit, `bond` for the first year of
-- ten-year treasury bonds. The same for every home, fetched by the server.
CREATE TABLE market_rates (
  kind text PRIMARY KEY CHECK (kind IN ('deposit', 'bond')),
  rate numeric(6, 3) NOT NULL,
  month char(7) NOT NULL
);
