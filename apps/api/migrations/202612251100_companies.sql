-- Popular companies are recognized from one list in the app (companies.json), no longer from rules copied to each home.

-- Which starting category it is, whatever it is called now.
ALTER TABLE categories ADD COLUMN key text;
UPDATE categories c SET key = x.key
  FROM households h, (VALUES
    ('food', 'Jedzenie i zakupy'), ('eatingOut', 'Restauracje'), ('transport', 'Transport'),
    ('home', 'Mieszkanie i rachunki'), ('health', 'Zdrowie'), ('fun', 'Rozrywka'),
    ('subscriptions', 'Subskrypcje'), ('clothes', 'Ubrania'), ('children', 'Dzieci'), ('gifts', 'Prezenty'),
    ('income', 'Wynagrodzenie'), ('other', 'Inne')) AS x(key, name)
  WHERE h.id = c.household_id AND h.bank_ready AND c.name = x.name;
ALTER TABLE categories ADD UNIQUE (household_id, key);

ALTER TABLE bank_tx DROP CONSTRAINT bank_tx_category_by_check,
  ADD CONSTRAINT bank_tx_category_by_check CHECK (category_by IN ('rule', 'user', 'company'));

-- The list a home's older transactions were last compared with.
ALTER TABLE households ADD COLUMN companies_seen text;

-- Copied starting rules nobody changed: not made from a purchase, and still with the category they came with.
DELETE FROM category_rules r USING categories c, (VALUES
    ('biedronka', 'food'), ('lidl', 'food'), ('zabka', 'food'), ('kaufland', 'food'), ('carrefour', 'food'),
    ('auchan', 'food'), ('dino', 'food'), ('netto', 'food'), ('stokrotka', 'food'), ('orlen', 'transport'),
    ('circle k', 'transport'), ('shell', 'transport'), ('uber', 'transport'), ('bolt', 'transport'),
    ('pkp', 'transport'), ('jakdojade', 'transport'), ('rossmann', 'health'), ('apteka', 'health'),
    ('netflix', 'subscriptions'), ('spotify', 'subscriptions'), ('mcdonalds', 'eatingOut'), ('kfc', 'eatingOut'),
    ('pyszne', 'eatingOut'), ('restauracja', 'eatingOut'), ('pizzeria', 'eatingOut'), ('kawiarnia', 'eatingOut'),
    ('czynsz', 'home'), ('wspolnota mieszkaniowa', 'home'), ('spoldzielnia mieszkaniowa', 'home'),
    ('rata kredytu', 'home'), ('tauron', 'home'), ('pge', 'home'), ('pgnig', 'home'), ('enea', 'home'),
    ('energa', 'home'), ('ztm', 'transport'), ('mpk', 'transport'), ('hebe', 'health'), ('cinema city', 'fun'),
    ('multikino', 'fun'), ('zara', 'clothes'), ('reserved', 'clothes'), ('ccc', 'clothes'),
    ('wynagrodzenie', 'income')) AS x(pattern, key)
  WHERE c.id = r.category_id AND r.pattern = x.pattern AND c.key = x.key AND r.tx_ids = '{}' AND r.gone_from = '{}';
