-- A third budget method, none: only accounts. Payments are then an add-on, off until ticked.
ALTER TABLE saving_methods DROP CONSTRAINT saving_methods_budget_check;
ALTER TABLE saving_methods ADD CONSTRAINT saving_methods_budget_check CHECK (budget IN ('envelopes', '503020', 'none'));
ALTER TABLE saving_methods ADD COLUMN bills boolean NOT NULL DEFAULT false;
