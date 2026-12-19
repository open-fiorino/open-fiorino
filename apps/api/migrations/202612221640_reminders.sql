-- Reminders written by a person; `source` marks one offered by a screen (a tax date), so it is made once.
CREATE TABLE reminders (
  id         bigserial PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  title      text NOT NULL,
  day        date NOT NULL,
  source     text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, source)
);

-- Put off or closed reminders made from data, by their key (e.g. `ike:2026`, `bill:3:2026-12-24`).
CREATE TABLE reminder_marks (
  user_id       bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  key           text NOT NULL,
  snoozed_until date,
  closed        boolean NOT NULL DEFAULT false,
  PRIMARY KEY (user_id, key)
);

-- Kinds of reminders a person switched off.
CREATE TABLE reminder_prefs (
  user_id bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  off     text[] NOT NULL DEFAULT '{}'
);
