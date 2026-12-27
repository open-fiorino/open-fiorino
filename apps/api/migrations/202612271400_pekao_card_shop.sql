-- A card payment from Pekao was saved under the masked number of the card, or under its kind. It now has no
-- description, so the shop names it, and a fingerprint made the way `fingerprint` in `bank/engine.ts` makes it, so
-- the same file uploaded again adds nothing. Rows removed earlier are found by the key they had (`formerly`).
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TEMP TABLE card_shop ON COMMIT DROP AS
SELECT t.id FROM bank_tx t JOIN bank_accounts a ON a.id = t.account_id
WHERE a.bank = 'Pekao' AND t.source = 'file' AND t.counterparty <> ''
  AND (t.description ~ '^\d*[*xX.]{3,}\d{2,8}$' OR t.description LIKE 'TRANSAKCJA KART%');

-- The same steps as `normalizeText`, with the case lowered last so it never depends on the locale of the database.
CREATE FUNCTION pg_temp.plain(s text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT btrim(regexp_replace(
    lower(regexp_replace(normalize(translate(s, U&'\0141\0142', 'll'), NFD), '[\u0300-\u036f]', '', 'g')),
    '[^a-z0-9]+', ' ', 'g'))
$$;

-- A negative occurrence is free, so no two rows meet on the unique key while it changes.
UPDATE bank_tx t SET description = '', occurrence = -t.id,
  fingerprint = encode(digest(concat_ws('|', to_char(t.date, 'YYYY-MM-DD'), t.amount::text, '',
                                        pg_temp.plain(t.counterparty)), 'sha1'), 'hex')
FROM card_shop c WHERE c.id = t.id;

UPDATE bank_tx t SET occurrence = n.occurrence
FROM (
  SELECT x.id, coalesce((SELECT max(o.occurrence) FROM bank_tx o WHERE o.account_id = x.account_id
                           AND o.fingerprint = x.fingerprint AND o.occurrence > 0), 0)
               + row_number() OVER (PARTITION BY x.account_id, x.fingerprint ORDER BY x.id) AS occurrence
  FROM bank_tx x WHERE x.occurrence < 0
) n WHERE n.id = t.id;
