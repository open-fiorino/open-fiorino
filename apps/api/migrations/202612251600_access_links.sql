-- A one-time link from the command line sets a password: for someone who forgot it, or for an account just added.
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
CREATE TABLE access_links (
  -- One waits for a person; a new one takes the place of the earlier.
  user_id    bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);
