-- Treasury bonds are instruments valued from the interest tables, not by a price source.
ALTER TABLE instruments
  DROP CONSTRAINT instruments_kind_check,
  ADD CONSTRAINT instruments_kind_check CHECK (kind IN ('stock', 'fund', 'bond'));
