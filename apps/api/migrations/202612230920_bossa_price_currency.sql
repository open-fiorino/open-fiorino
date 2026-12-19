-- Bossa gives prices of foreign shares in zloty; they were kept as if in the currency of the exchange.
UPDATE broker_ops o SET currency = 'PLN'
FROM broker_accounts a, instruments i
WHERE a.id = o.account_id AND i.id = o.instrument_id
  AND o.adapter = 'bossa' AND o.type IN ('buy', 'sell') AND a.currency = 'PLN'
  AND i.currency IS DISTINCT FROM 'PLN' AND o.currency IS DISTINCT FROM 'PLN'
  AND abs(abs(o.amount) - o.quantity * o.price) <= 0.02;
