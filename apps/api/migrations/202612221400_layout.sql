CREATE TABLE user_layout (
  user_id   bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  features  jsonb NOT NULL DEFAULT '{}',
  dashboard jsonb
);
