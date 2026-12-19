-- Variable rate, grace period, overpayment fee and home value; bank balance as a loan event.
ALTER TABLE loans
  ADD COLUMN rate_type    text NOT NULL DEFAULT 'fixed' CHECK (rate_type IN ('fixed', 'periodic', 'variable')),
  ADD COLUMN fixed_until  date,
  ADD COLUMN index_name   text NOT NULL DEFAULT '',
  ADD COLUMN index_rate   numeric(7, 4) CHECK (index_rate BETWEEN -10 AND 100),
  ADD COLUMN margin       numeric(7, 4) CHECK (margin BETWEEN 0 AND 100),
  ADD COLUMN grace        integer NOT NULL DEFAULT 0 CHECK (grace BETWEEN 0 AND 599),
  ADD COLUMN fee_percent  numeric(5, 2) CHECK (fee_percent BETWEEN 0 AND 10),
  ADD COLUMN fee_until    date,
  ADD COLUMN home_value   numeric(14, 2) CHECK (home_value > 0),
  ADD CHECK (rate_type = 'fixed' OR (index_rate IS NOT NULL AND margin IS NOT NULL)),
  ADD CHECK (rate_type <> 'periodic' OR fixed_until IS NOT NULL);

ALTER TABLE loan_events DROP CONSTRAINT loan_events_type_check, DROP CONSTRAINT loan_events_check;
ALTER TABLE loan_events
  ADD CHECK (type IN ('overpayment', 'rate', 'balance')),
  ADD CHECK (
    (type = 'overpayment' AND amount IS NOT NULL AND effect IS NOT NULL)
    OR (type = 'rate' AND rate IS NOT NULL)
    OR (type = 'balance' AND amount IS NOT NULL)
  );
