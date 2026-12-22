-- The crest of five rules. Awards of badges that went or joined a rule stay as they are, so each can be brought back.

-- How each rule stands now, kept with the rest when the badges are worked out; user_id null: a rule of the home.
CREATE TABLE badge_rules (
  household_id bigint NOT NULL REFERENCES households ON DELETE CASCADE,
  user_id      bigint REFERENCES users ON DELETE CASCADE,
  rule         text NOT NULL,
  now          jsonb NOT NULL,
  UNIQUE NULLS NOT DISTINCT (household_id, user_id, rule)
);
CREATE INDEX badge_rules_user ON badge_rules (user_id) WHERE user_id IS NOT NULL;

-- Badges that prove a rule meet it on their day, also when the data they came from is gone.
INSERT INTO badge_awards (household_id, user_id, badge, level, earned_on, members)
SELECT DISTINCT ON (household_id, user_id, rule) household_id, user_id, rule, 1, earned_on, members
FROM (
  SELECT *, 'safetyCushion' AS rule FROM badge_awards WHERE badge = 'cushion' AND level >= 2
  UNION ALL
  SELECT *, 'futureAccount' FROM badge_awards WHERE badge = 'retirement'
  UNION ALL
  -- Held five years: three were reached two years before.
  SELECT id, household_id, user_id, badge, level, (earned_on - interval '2 years')::date, created_at, members, 'patience'
  FROM badge_awards WHERE badge = 'longDistance'
) proved
ORDER BY household_id, user_id, rule, earned_on
ON CONFLICT DO NOTHING;

-- Picks of badges that are no moment now are left out of invitations.
UPDATE public_profiles SET top = ARRAY(
  SELECT t FROM unnest(top) WITH ORDINALITY AS x (t, i)
  WHERE t = ANY ('{firstPurchase,firstDividend,firstBond,firstEtf,investingYears,fullIke,fullIkze,steelNerves,
    greenYear,beatInflation,backFromBottom,doubled,tenTimes,tenThousand,hundredThousand,million,yearOfFreedom,
    aboveDebts,goalMet,sharedGoal,childsJar,planKept,withinPlan,calmDecember,halfSaved,firstOverpayment,
    bigOverpayment,betterTerms,shorterLoan,savedInterest,turningPoint,paidOffLoan,debtFree,betterTogether,
    anniversary,christmasGift}'::text[])
  ORDER BY i
) WHERE top <> '{}';

-- What the past data brings now comes as one quiet message, as on the first day.
UPDATE badge_prefs SET seen_at = NULL;
UPDATE households SET badges_at = NULL;
