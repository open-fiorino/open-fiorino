-- Loan instalments became a reminder kind of their own; whoever switched payments off keeps them off.
UPDATE reminder_prefs SET off = off || '{loan}' WHERE 'payment' = ANY(off) AND NOT 'loan' = ANY(off);
