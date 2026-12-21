-- An envelope is one category with an amount. Payments count together, jars have amounts per month, and money to
-- distribute passes from month to month.

-- Money passes on from this month; nothing earlier was planned this way.
ALTER TABLE households ADD COLUMN plan_from date CHECK (extract(day FROM plan_from) = 1),
  -- The person does not want to be asked again about joining categories.
  ADD COLUMN join_declined boolean NOT NULL DEFAULT false;
UPDATE households h SET plan_from = date_trunc('month', current_date)::date
  WHERE EXISTS (SELECT 1 FROM envelopes e WHERE e.household_id = h.id)
     OR EXISTS (SELECT 1 FROM jars j WHERE j.household_id = h.id);

-- A colour is a place on the list of eight in `starting.ts`, an icon a name of a drawing.
ALTER TABLE envelopes ADD COLUMN color smallint CHECK (color BETWEEN 0 AND 7), ADD COLUMN icon text,
  -- What is left at the end of a month stays instead of going back to the money to distribute.
  ADD COLUMN keep boolean NOT NULL DEFAULT false;
UPDATE envelopes e SET color = x.color, icon = x.icon
  FROM (SELECT DISTINCT ON (ec.envelope_id) ec.envelope_id AS id, k.color, k.icon
        FROM envelope_categories ec JOIN categories c ON c.id = ec.category_id
        JOIN (VALUES ('food', 1, 'shopping'), ('eatingOut', 2, 'food'), ('transport', 3, 'transport'),
                     ('clothes', 4, 'clothes'), ('other', 4, 'other'), ('gifts', 4, 'gift'), ('health', 5, 'health'),
                     ('fun', 6, 'fun'), ('children', 7, 'children'), ('home', 0, 'payments'),
                     ('subscriptions', 0, 'payments')) AS k(key, color, icon) ON k.key = c.key
        ORDER BY ec.envelope_id, c.id) x
  WHERE x.id = e.id;
UPDATE envelopes e SET color = 1 + (x.n - 1) % 7, icon = 'envelope'
  FROM (SELECT id, row_number() OVER (PARTITION BY household_id ORDER BY id) AS n FROM envelopes) x
  WHERE x.id = e.id AND e.color IS NULL;
ALTER TABLE envelopes ALTER COLUMN color SET NOT NULL, ALTER COLUMN icon SET NOT NULL;

ALTER TABLE envelope_plans DROP COLUMN carried,
  -- So a move of money is not taken back after somebody set the amount anew.
  ADD COLUMN changed_at timestamptz NOT NULL DEFAULT now();

-- A jar may have no goal and no date, and its amount may differ from month to month.
ALTER TABLE jars ALTER COLUMN target DROP NOT NULL, ALTER COLUMN due DROP NOT NULL;
CREATE TABLE jar_plans (
  jar_id     bigint NOT NULL REFERENCES jars ON DELETE CASCADE,
  month      date NOT NULL CHECK (extract(day FROM month) = 1),
  amount     numeric(14, 2) NOT NULL CHECK (amount >= 0),
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (jar_id, month)
);
-- This month's deposits were made by hand; the monthly amount counts by itself from the next one.
INSERT INTO jar_plans (jar_id, month, amount)
  SELECT j.id, h.plan_from, 0 FROM jars j JOIN households h ON h.id = j.household_id
  UNION ALL
  SELECT j.id, (h.plan_from + interval '1 month')::date, j.monthly FROM jars j JOIN households h ON h.id = j.household_id;
ALTER TABLE jars DROP COLUMN monthly;

-- The Buffer becomes a jar with what it has this month.
INSERT INTO jars (household_id, name, start, initial, user_id)
  SELECT e.household_id,
         'Na niespodzianki' || CASE WHEN EXISTS (SELECT 1 FROM jars j WHERE j.household_id = e.household_id
                                                   AND j.name = 'Na niespodzianki') THEN ' (Bufor)' ELSE '' END,
         date_trunc('month', current_date)::date,
         coalesce((SELECT p.amount FROM envelope_plans p WHERE p.envelope_id = e.id AND p.month <= current_date
                   ORDER BY p.month DESC LIMIT 1), 0), e.user_id
  FROM envelopes e WHERE e.buffer
  ON CONFLICT DO NOTHING;
DELETE FROM envelopes WHERE buffer;
INSERT INTO saving_methods (household_id, jars)
  SELECT DISTINCT household_id, true FROM jars WHERE target IS NULL
  ON CONFLICT (household_id) DO UPDATE SET jars = true;
ALTER TABLE envelopes DROP COLUMN buffer, DROP COLUMN grp;
DROP TABLE envelope_next_undo;
-- Installments are payments, so a loan needs no envelope.
ALTER TABLE loans DROP COLUMN envelope_id;

-- Money moved in a month between envelopes, jars and the money to distribute (both sides empty).
CREATE TABLE envelope_moves (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  household_id  bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  month         date NOT NULL CHECK (extract(day FROM month) = 1),
  from_envelope bigint REFERENCES envelopes ON DELETE CASCADE,
  from_jar      bigint REFERENCES jars ON DELETE CASCADE,
  to_envelope   bigint REFERENCES envelopes ON DELETE CASCADE,
  to_jar        bigint REFERENCES jars ON DELETE CASCADE,
  amount        numeric(14, 2) NOT NULL CHECK (amount > 0),
  user_id       bigint REFERENCES users ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (from_envelope IS NULL OR from_jar IS NULL),
  CHECK (to_envelope IS NULL OR to_jar IS NULL)
);
CREATE INDEX envelope_moves_household ON envelope_moves (household_id, month);
CREATE INDEX envelope_moves_from ON envelope_moves (from_envelope) WHERE from_envelope IS NOT NULL;
CREATE INDEX envelope_moves_to ON envelope_moves (to_envelope) WHERE to_envelope IS NOT NULL;
CREATE INDEX envelope_moves_from_jar ON envelope_moves (from_jar) WHERE from_jar IS NOT NULL;
CREATE INDEX envelope_moves_to_jar ON envelope_moves (to_jar) WHERE to_jar IS NOT NULL;
CREATE INDEX envelope_moves_user ON envelope_moves (user_id) WHERE user_id IS NOT NULL;

-- A payment that changes every month, and its real amount typed before the statement comes.
ALTER TABLE bills ADD COLUMN varies boolean NOT NULL DEFAULT false;
CREATE TABLE bill_actuals (
  bill_id bigint NOT NULL REFERENCES bills ON DELETE CASCADE,
  month   date NOT NULL CHECK (extract(day FROM month) = 1),
  amount  numeric(14, 2) NOT NULL CHECK (amount > 0),
  PRIMARY KEY (bill_id, month)
);

-- The last joining of categories, whole, so it can be undone until the next one.
CREATE TABLE category_joins (
  household_id bigint PRIMARY KEY REFERENCES households ON DELETE CASCADE,
  made_at      timestamptz NOT NULL DEFAULT now(),
  data         jsonb NOT NULL
);
