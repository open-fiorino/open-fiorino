-- The form of taxation decides whether IKZE lowers the tax and which rates are possible.
ALTER TABLE tax_years
  DROP CONSTRAINT tax_years_ikze_rate_check,
  ALTER COLUMN ikze_rate TYPE numeric(3, 1),
  ADD CHECK (ikze_rate BETWEEN 0 AND 32),
  ADD COLUMN ikze_form text CHECK (ikze_form IN ('scale', 'linear', 'lump', 'card'));
UPDATE tax_years SET ikze_form = CASE WHEN ikze_rate = 19 THEN 'linear' ELSE 'scale' END WHERE ikze_rate IS NOT NULL;
