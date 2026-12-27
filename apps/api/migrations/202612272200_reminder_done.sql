-- A reminder of one's own is ended, not deleted, so "Cofnij" on the dashboard can bring it back.
ALTER TABLE reminders ADD COLUMN done boolean NOT NULL DEFAULT false;
