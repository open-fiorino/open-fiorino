-- The menu counts every reminder not done, so whether one was opened from it is no longer kept.
DELETE FROM reminder_marks WHERE NOT closed AND snoozed_until IS NULL;
ALTER TABLE reminder_marks DROP COLUMN seen;
