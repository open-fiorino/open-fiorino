CREATE TABLE user_layout (
  user_id   bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  features  jsonb NOT NULL DEFAULT '{}',
  dashboard jsonb,
  -- Accounts from before pillars existed: what they have data for stays on.
  from_data boolean NOT NULL DEFAULT false
);
INSERT INTO user_layout (user_id, from_data) SELECT id, true FROM users;
