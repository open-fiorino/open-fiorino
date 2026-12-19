-- InPost left the Amsterdam exchange and its prices now come from another listing: fetch them again.
UPDATE instruments SET synced_at = NULL WHERE symbol = 'INPST.NL' AND yahoo_symbol IS NULL;
