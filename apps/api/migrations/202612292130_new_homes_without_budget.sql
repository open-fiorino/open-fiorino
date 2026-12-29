-- Homes from before keep envelopes, also those that never saved a choice; a new home starts without a budget.
INSERT INTO saving_methods (household_id, budget)
  SELECT id, 'envelopes' FROM households h
  WHERE NOT EXISTS (SELECT 1 FROM saving_methods s WHERE s.household_id = h.id);
ALTER TABLE saving_methods ALTER COLUMN budget SET DEFAULT 'none';
