-- An own transfer chosen by someone who may not change the account on the other side: it names that account but
-- never takes a row there as its other side, so only those who may change an account decide about its rows.
ALTER TABLE bank_tx ADD COLUMN transfer_alone boolean NOT NULL DEFAULT false;
