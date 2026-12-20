-- Public rates, the same for every home, each from a day on: what saving pays (`deposit`, `bond`), the rates of the
-- National Bank of Poland with their history (`nbp_…`), monthly averages of WIBOR when switched on, and the average of
-- new home loans. A monthly rate stands on the first day of its month.
CREATE TABLE shared_rates (
  kind  text NOT NULL,
  since date NOT NULL,
  rate  numeric(6, 3) NOT NULL CHECK (rate BETWEEN 0 AND 50),
  PRIMARY KEY (kind, since)
);
INSERT INTO shared_rates (kind, since, rate)
  SELECT kind, (month || '-01')::date, rate FROM market_rates
  WHERE month ~ '^\d{4}-(0[1-9]|1[0-2])$' AND rate BETWEEN 0 AND 50;
DROP TABLE market_rates;
