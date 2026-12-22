-- The language a person reads the server's texts in: their choice, and the one their app spoke last.
ALTER TABLE users
  ADD COLUMN language text NOT NULL DEFAULT 'auto' CHECK (language IN ('auto', 'pl', 'en')),
  ADD COLUMN last_language text CHECK (last_language IN ('pl', 'en'));
