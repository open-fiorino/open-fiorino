CREATE TABLE passkeys (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  -- The name the device gave the key, base64url.
  key_id     text NOT NULL UNIQUE,
  public_key bytea NOT NULL,
  -- How many times the key has signed; some keys always say 0.
  sign_count bigint NOT NULL,
  transports text[] NOT NULL DEFAULT '{}',
  -- A key works only under the host it was made for.
  host       text NOT NULL,
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at    timestamptz
);
CREATE INDEX passkeys_user ON passkeys (user_id);

-- What the server has to remember between two steps of one signing in, such as the challenge of a passkey.
CREATE TABLE sign_in_steps (
  -- Of a random value in a cookie of the browser that started.
  token_hash text PRIMARY KEY,
  purpose    text NOT NULL,
  user_id    bigint REFERENCES users ON DELETE CASCADE,
  data       jsonb NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sign_in_steps_user ON sign_in_steps (user_id);
