-- Accounts at an OpenID Connect provider that people connected to their account here.
CREATE TABLE provider_accounts (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  issuer     text NOT NULL,
  -- Who it is at the provider; the e-mail may change there, this does not.
  sub        text NOT NULL,
  -- What the person sees in the list.
  shown      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at    timestamptz,
  UNIQUE (issuer, sub)
);
CREATE INDEX provider_accounts_user ON provider_accounts (user_id);
