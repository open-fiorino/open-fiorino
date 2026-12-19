CREATE TABLE businesses (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  household_id bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  user_id      bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  account_id   bigint UNIQUE REFERENCES bank_accounts ON DELETE SET NULL,
  name         text NOT NULL,
  tax          text NOT NULL CHECK (tax IN ('scale', 'linear', 'lump')),
  lump_rate    numeric(5, 2) CHECK (lump_rate > 0 AND lump_rate < 100),
  zus          text NOT NULL CHECK (zus IN ('start', 'preferential', 'small_plus', 'full')),
  zus_base     numeric(14, 2) CHECK (zus_base > 0),
  sickness     boolean NOT NULL DEFAULT true,
  vat          text NOT NULL CHECK (vat IN ('exempt', 'monthly', 'quarterly')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK ((tax = 'lump') = (lump_rate IS NOT NULL)),
  CHECK ((zus = 'small_plus') = (zus_base IS NOT NULL))
);
CREATE INDEX businesses_household ON businesses (household_id);

CREATE TABLE leases (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses ON DELETE CASCADE,
  name        text NOT NULL,
  lessor      text NOT NULL DEFAULT '',
  first_due   date NOT NULL,
  months      integer NOT NULL CHECK (months BETWEEN 1 AND 120),
  installment numeric(14, 2) NOT NULL CHECK (installment > 0),
  buyout      numeric(14, 2) NOT NULL DEFAULT 0 CHECK (buyout >= 0),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX leases_business ON leases (business_id);
