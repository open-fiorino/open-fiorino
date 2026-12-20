-- Rates of treasury bonds read from tables published after the ones in the code; only with BOND_TABLES=on.
CREATE TABLE bond_rates (
  series  text NOT NULL,
  -- Interest period, 1-based.
  period  smallint NOT NULL,
  -- Percent a year.
  rate    double precision NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (series, period)
);
