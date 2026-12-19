-- A reminder that was opened from the menu is no longer counted there.
ALTER TABLE reminder_marks ADD COLUMN seen boolean NOT NULL DEFAULT false;
