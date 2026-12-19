ALTER TABLE users
  ADD COLUMN totp_secret         text,
  ADD COLUMN totp_pending_secret text,
  ADD COLUMN totp_last_step      bigint;

CREATE TABLE recovery_codes (
  user_id   bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  code_hash text NOT NULL,
  PRIMARY KEY (user_id, code_hash)
);

ALTER TABLE sessions
  ADD COLUMN id         bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  ADD COLUMN user_agent text;
