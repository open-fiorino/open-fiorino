-- Bank accounts read through Enable Banking with a person's own key. Columns ending in _secret and _hash never leave
-- the server; the key itself is AES-GCM ciphertext.
CREATE TABLE bank_sync_keys (
  user_id    bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  app_id     text NOT NULL,
  key_secret text NOT NULL,
  -- The person agreed to what goes to Enable Banking; nothing is asked before that.
  agreed_at  timestamptz NOT NULL DEFAULT now()
);

-- One consent of a person at one bank; a new consent at the same bank takes the place of the old one.
CREATE TABLE bank_connections (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id        bigint NOT NULL REFERENCES bank_sync_keys (user_id) ON DELETE CASCADE,
  bank           text NOT NULL,
  country        text NOT NULL,
  session_secret text NOT NULL,
  valid_until    timestamptz NOT NULL,
  fetched_at     timestamptz,
  -- What came of the last fetch: a kind of error, or null after a good one.
  last_error     text,
  rows_new       integer NOT NULL DEFAULT 0,
  rows_dup       integer NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, country, bank)
);

-- Accounts the bank gave with the consent, and where their transactions go.
CREATE TABLE bank_connection_accounts (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  connection_id   bigint NOT NULL REFERENCES bank_connections ON DELETE CASCADE,
  -- Stays the same with every consent, unlike the id to fetch with, which is null when the last consent left it out.
  provider_hash   text NOT NULL,
  uid_secret      text,
  number          text NOT NULL DEFAULT '',
  name            text NOT NULL DEFAULT '',
  currency        text NOT NULL,
  kind            text NOT NULL,
  bank_account_id bigint REFERENCES bank_accounts ON DELETE SET NULL,
  skipped         boolean NOT NULL DEFAULT false,
  -- The day of the last good fetch.
  fetched_on      date,
  UNIQUE (connection_id, provider_hash)
);
CREATE INDEX bank_connection_accounts_account ON bank_connection_accounts (bank_account_id)
  WHERE bank_account_id IS NOT NULL;

-- `synced`: the bank itself gave the row, so a file finds it by the day and the amount. `bank_ref`: its number there.
-- `booked`: the day of booking when it differs from the day of the operation.
ALTER TABLE bank_tx
  ADD COLUMN synced boolean NOT NULL DEFAULT false,
  ADD COLUMN bank_ref text,
  ADD COLUMN booked date;

-- A removed row must be recognised by the bank as well as by a file; rows removed before have only a fingerprint.
ALTER TABLE bank_tx_removed
  ADD COLUMN synced boolean NOT NULL DEFAULT false,
  ADD COLUMN bank_ref text,
  ADD COLUMN booked date,
  ADD COLUMN date date,
  ADD COLUMN amount numeric(18, 2);
