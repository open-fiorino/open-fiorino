-- Who paid a PPK deposit; NULL: guessed from its description.
ALTER TABLE broker_ops ADD COLUMN payer text CHECK (payer IN ('self', 'employer', 'state'));

-- Deposits of a year typed in by hand for an IKE, IKZE or OKI account; they replace the ones counted from operations.
CREATE TABLE relief_paid (
  account_id bigint NOT NULL REFERENCES broker_accounts ON DELETE CASCADE,
  year       integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  amount     numeric(14, 2) NOT NULL CHECK (amount >= 0),
  PRIMARY KEY (account_id, year)
);

-- The person's income tax rate and whether they run a business, for the IKZE deduction and limit.
ALTER TABLE tax_years
  ADD COLUMN ikze_rate integer CHECK (ikze_rate IN (12, 19, 32)),
  ADD COLUMN ikze_business boolean;
