-- The Buffer: at most one marked envelope per household, a reserve outside the spending plan.
ALTER TABLE envelopes ADD COLUMN buffer boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX envelopes_one_buffer ON envelopes (household_id) WHERE buffer;

-- The part of a month's plan that came from earlier months, not from this month's income.
ALTER TABLE envelope_plans ADD COLUMN carried numeric(14, 2) NOT NULL DEFAULT 0 CHECK (carried >= 0);
