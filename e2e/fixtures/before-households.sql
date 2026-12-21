-- Invented data on the schema before households: two people, every kind of data.
INSERT INTO users (id, email, name, household, password_hash) OVERRIDING SYSTEM VALUE VALUES
  (1, 'ola@example.com', 'Ola', 'Dom Oli', 'x'),
  (2, 'tomek@example.com', 'Tomek', 'Nasz dom', 'x');

INSERT INTO api_tokens (id, user_id, name, token_hash) OVERRIDING SYSTEM VALUE VALUES (1, 1, 'Agent', 'x');

INSERT INTO imports (id, user_id, kind, filename, rows_new, rows_dup, date_from, date_to) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'xtb', 'historia.xlsx', 4, 0, '2024-01-02', '2024-06-10'),
  (2, 1, 'bank', 'mbank.csv', 4, 0, '2026-11-05', '2026-12-10'),
  (3, 1, 'bank', 'pusty.csv', 0, 4, '2026-11-05', '2026-12-10'),
  (4, 2, 'bank', 'pko.csv', 1, 0, '2026-12-03', '2026-12-03');

INSERT INTO broker_accounts (id, user_id, broker, number, name, currency, wrapper) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'XTB', '1000001', 'XTB', 'PLN', 'regular'),
  (2, 1, 'manual', 'reczny', 'IKE', 'PLN', 'ike');

-- Marked as not known to the source and just asked about, so nothing is fetched and the quotes below stay.
INSERT INTO instruments (id, symbol, name, currency, price_status, prices_from, synced_at) OVERRIDING SYSTEM VALUE VALUES
  (1, 'AAA.PL', 'AAA', 'PLN', 'missing', '2023-11-01', now() + interval '10 years'),
  (2, 'BBB.PL', 'BBB', 'PLN', 'missing', '2023-11-01', now() + interval '10 years');

-- Ola pointed BBB at another symbol, whose quotes are stored above and below.
UPDATE instruments SET yahoo_symbol = 'BBQ.WA' WHERE id = 2;

INSERT INTO prices (instrument_id, date, close) VALUES
  (1, '2024-01-02', 100), (1, '2024-06-03', 120), (1, '2025-01-02', 150),
  (2, '2024-03-01', 40), (2, '2025-06-02', 55);

INSERT INTO broker_ops (id, user_id, account_id, instrument_id, import_id, source, external_id, type, time, quantity, price, amount, comment)
OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 1, NULL, 1, 'xtb', '501', 'deposit', '2024-01-02 09:00', NULL, NULL, 1000, 'Wpłata'),
  (2, 1, 1, 1, 1, 'xtb', '502', 'buy', '2024-01-02 10:00', 5, 100, -500, 'OPEN BUY 5 @ 100'),
  (3, 1, 1, 1, 1, 'xtb', '503', 'sell', '2024-06-03 10:00', 1, 120, 120, 'CLOSE BUY 1 @ 120'),
  (4, 1, 1, 1, 1, 'xtb', '504', 'dividend', '2024-06-10 10:00', NULL, NULL, 20, 'Dywidenda'),
  (5, 1, 2, 2, NULL, 'manual', 'm1', 'buy', '2024-03-01 12:00', 10, 40, -400, '');

INSERT INTO bank_accounts (id, user_id, name, bank, number, currency, cash, balance, balance_date, balance_source)
OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'mBank', 'mBank', '11114020040000300200000001', 'PLN', false, 5000, '2026-11-30', 'file'),
  (2, 1, 'Gotówka', '', '', 'PLN', true, NULL, NULL, NULL),
  (3, 1, 'Konto w euro', 'mBank', '11114020040000300200000002', 'EUR', false, 300, '2026-12-01', 'manual'),
  (4, 2, 'PKO', 'PKO BP', '22102000000000000000000001', 'PLN', false, 900, '2026-12-01', 'file');

INSERT INTO categories (id, user_id, name) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'Jedzenie i zakupy'), (2, 1, 'Dom'), (3, 1, 'Transport'), (4, 2, 'Jedzenie i zakupy');

INSERT INTO category_rules (id, user_id, pattern, category_id) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'biedronka', 1), (2, 2, 'biedronka', 4), (3, 1, 'lidl', 3), (4, 1, 'warzywniak', 1);

INSERT INTO bank_tx (id, user_id, account_id, import_id, source, fingerprint, date, amount, description, counterparty,
                     category_id, category_by, transfer, transfer_by)
OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 1, 2, 'file', 'f1', '2026-11-05', -80, 'BIEDRONKA 12', 'Biedronka', 1, 'rule', false, NULL),
  (2, 1, 1, 2, 'file', 'f2', '2026-12-02', -100, 'BIEDRONKA 13', 'Biedronka', 1, 'rule', false, NULL),
  (3, 1, 1, 2, 'file', 'f3', '2026-12-05', -300, 'Czynsz', 'Spółdzielnia', 2, 'user', false, NULL),
  (4, 1, 1, 2, 'file', 'f4', '2026-12-10', 4000, 'Pensja', 'Firma', NULL, NULL, false, NULL),
  (5, 1, 2, NULL, 'manual', 'manual:1', '2026-12-11', -50, 'Bazar', '', 1, 'user', false, NULL),
  (6, 1, 1, NULL, 'manual', 'manual:2', '2026-12-12', -200, 'Do portfela', '', NULL, NULL, true, 'user'),
  (7, 1, 3, NULL, 'manual', 'manual:3', '2026-12-12', -20, 'Bilet', '', 3, 'user', false, NULL),
  (8, 2, 4, 4, 'file', 'f5', '2026-12-03', -42, 'BIEDRONKA 1', 'Biedronka', 4, 'rule', false, NULL);

INSERT INTO envelopes (id, user_id, name, grp) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'Jedzenie', 'daily'), (2, 1, 'Mieszkanie', 'fixed'), (3, 2, 'Zakupy', 'daily');
INSERT INTO envelope_categories (category_id, envelope_id) VALUES (1, 1), (2, 2), (4, 3);
INSERT INTO envelope_plans (envelope_id, month, amount) VALUES
  (1, '2026-11-01', 500), (1, '2026-12-01', 600), (2, '2026-12-01', 300), (3, '2026-12-01', 100);

INSERT INTO loans (id, user_id, name, bank, amount, first_due, months, rate, kind) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'Mieszkanie', 'mBank', 300000, '2020-01-15', 360, 7.5, 'equal'),
  (2, 2, 'Auto', 'PKO BP', 20000, '2025-01-10', 48, 9, 'decreasing');
INSERT INTO loan_events (id, loan_id, type, date, amount, rate, effect) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'overpayment', '2023-03-01', 10000, NULL, 'shorter'),
  (2, 1, 'rate', '2024-01-01', NULL, 6.5, NULL);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users', 'api_tokens', 'imports', 'broker_accounts', 'instruments', 'broker_ops',
    'bank_accounts', 'categories', 'category_rules', 'bank_tx', 'envelopes', 'loans', 'loan_events'] LOOP
    EXECUTE format('SELECT setval(pg_get_serial_sequence(%L, ''id''), (SELECT max(id) FROM %I))', t, t);
  END LOOP;
END $$;
