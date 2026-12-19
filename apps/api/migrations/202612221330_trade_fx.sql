-- fx_rate: account currency per one unit of `currency`; NULL with 'nbp' means the NBP rate of the day.
ALTER TABLE broker_ops
  ADD COLUMN currency text,
  ADD COLUMN fx_rate double precision CHECK (fx_rate > 0),
  ADD COLUMN fx_source text NOT NULL DEFAULT 'nbp' CHECK (fx_source IN ('entered', 'account', 'nbp'));

UPDATE broker_ops o SET currency = i.currency FROM instruments i WHERE i.id = o.instrument_id;

UPDATE broker_ops SET fx_source = 'account', fx_rate = abs(amount) / (quantity * price)
WHERE type IN ('buy', 'sell') AND quantity > 0 AND price > 0 AND amount <> 0;
