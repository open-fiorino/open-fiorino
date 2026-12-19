-- PLN per one unit of `cur` on `day`: the NBP table of that day or the latest before it; NULL when none is stored.
CREATE FUNCTION fx_rate(cur bpchar, day date) RETURNS double precision
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN cur = 'PLN' THEN 1::double precision ELSE
    (SELECT r.rate FROM fx_rates r WHERE r.currency = cur AND r.date <= day ORDER BY r.date DESC LIMIT 1) END
$$;

-- A bank transaction in PLN at the rate of its day; NULL when that rate is not known.
CREATE FUNCTION pln(t bank_tx) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT round(t.amount * fx_rate(a.currency, t.date)::numeric, 2) FROM bank_accounts a WHERE a.id = t.account_id
$$;
