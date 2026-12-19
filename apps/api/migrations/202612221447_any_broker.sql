-- Brokers and account types beyond the first broker; file operations name the adapter that read them.
UPDATE broker_accounts SET broker = CASE WHEN broker = 'XTB' THEN 'xtb' ELSE 'other' END;
ALTER TABLE broker_accounts
  ALTER COLUMN broker DROP DEFAULT,
  ADD CONSTRAINT broker_accounts_broker_check
    CHECK (broker IN ('xtb', 'bossa', 'ing', 'mbank', 'pko', 'ibkr', 'other')),
  ADD COLUMN broker_name text,
  DROP CONSTRAINT broker_accounts_wrapper_check,
  ADD CONSTRAINT broker_accounts_wrapper_check CHECK (wrapper IN ('regular', 'ike', 'ikze', 'oki', 'ppk'));

ALTER TABLE broker_ops
  ADD COLUMN adapter text,
  DROP CONSTRAINT broker_ops_source_check,
  DROP CONSTRAINT broker_ops_type_check;
UPDATE broker_ops SET source = 'file', adapter = 'xtb' WHERE source = 'xtb';
UPDATE broker_ops SET adapter = 'xtb' WHERE source = 'mail';
ALTER TABLE broker_ops
  ADD CONSTRAINT broker_ops_source_check CHECK (source IN ('file', 'manual', 'mcp', 'mail')),
  ADD CONSTRAINT broker_ops_type_check CHECK (type IN
    ('buy', 'sell', 'dividend', 'tax', 'fee', 'interest', 'deposit', 'withdrawal', 'cfd', 'other', 'value'));

ALTER TABLE imports ADD COLUMN adapter text;
UPDATE imports SET kind = 'broker', adapter = 'xtb' WHERE kind = 'xtb';
