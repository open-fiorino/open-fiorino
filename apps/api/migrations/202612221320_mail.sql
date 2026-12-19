-- One mailbox per person, read over IMAP. Columns ending in _secret hold AES-GCM ciphertext only.
CREATE TABLE mailboxes (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         bigint NOT NULL UNIQUE REFERENCES users ON DELETE CASCADE,
  host            text NOT NULL,
  port            integer NOT NULL CHECK (port BETWEEN 1 AND 65535),
  tls             boolean NOT NULL DEFAULT true,
  username        text NOT NULL,
  password_secret text NOT NULL,
  folder          text NOT NULL DEFAULT 'INBOX',
  senders         text[] NOT NULL DEFAULT '{}',
  uid_validity    bigint,
  last_uid        bigint NOT NULL DEFAULT 0,
  checked_at      timestamptz,
  last_error      text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mail_messages (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mailbox_id   bigint NOT NULL REFERENCES mailboxes ON DELETE CASCADE,
  uid_validity bigint NOT NULL,
  uid          bigint NOT NULL,
  message_id   text NOT NULL DEFAULT '',
  sender       text NOT NULL DEFAULT '',
  subject      text NOT NULL DEFAULT '',
  sent_at      timestamptz,
  status       text NOT NULL CHECK (status IN
    ('imported', 'duplicate', 'password', 'unrecognized', 'skipped', 'rejected', 'failed')),
  reason       text NOT NULL DEFAULT '',
  attachments  jsonb NOT NULL DEFAULT '[]',
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mailbox_id, uid_validity, uid)
);
CREATE INDEX mail_messages_mailbox ON mail_messages (mailbox_id, created_at);

-- Passwords of PDF files, per person; never sent back to the browser.
CREATE TABLE pdf_passwords (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  name            text NOT NULL,
  sender          text NOT NULL DEFAULT '',
  password_secret text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);

ALTER TABLE broker_ops DROP CONSTRAINT broker_ops_source_check;
ALTER TABLE broker_ops ADD CONSTRAINT broker_ops_source_check CHECK (source IN ('xtb', 'manual', 'mcp', 'mail'));
