CREATE TABLE chat_consents (
  user_id  bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  given_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE chat_threads (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  title      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_threads_user ON chat_threads (user_id, updated_at);

CREATE TABLE chat_messages (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  thread_id  bigint NOT NULL REFERENCES chat_threads ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('user', 'assistant')),
  text       text NOT NULL,
  sources    jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chat_messages_thread ON chat_messages (thread_id, id);

-- Questions asked per day; kept apart from threads, so deleting a conversation does not reset the limit.
CREATE TABLE chat_usage (
  user_id   bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  day       date NOT NULL,
  questions int NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
