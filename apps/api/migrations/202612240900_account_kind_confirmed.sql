-- A file never says what kind of account it is, so a kind nobody picked waits for the owner to confirm it.
ALTER TABLE broker_accounts ADD COLUMN kind_confirmed boolean NOT NULL DEFAULT true;
UPDATE broker_accounts a SET kind_confirmed = false
WHERE EXISTS (SELECT 1 FROM imports i WHERE i.broker_account_id = a.id);
