-- The home's one investment goal: an amount by a month. Without `monthly` the pace of past deposits counts.
CREATE TABLE investment_goals (
  household_id bigint PRIMARY KEY REFERENCES households ON DELETE CASCADE,
  amount       numeric(14, 2) NOT NULL CHECK (amount > 0),
  month        date NOT NULL CHECK (extract(day FROM month) = 1),
  monthly      numeric(12, 2) CHECK (monthly >= 0),
  -- Expected return a year, in percent; an assumption of the person.
  yearly       numeric(4, 2) NOT NULL DEFAULT 0 CHECK (yearly BETWEEN 0 AND 30)
);
