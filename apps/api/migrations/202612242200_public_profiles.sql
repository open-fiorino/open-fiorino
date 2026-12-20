-- What a person lets others see of their badges, on a page with a link and in their invitations. Nothing until they switch it on.
CREATE TABLE public_profiles (
  user_id     bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  -- Shown instead of the first name.
  nickname    text,
  crest       boolean NOT NULL DEFAULT false,
  badges      boolean NOT NULL DEFAULT false,
  home_badges boolean NOT NULL DEFAULT false,
  streaks     boolean NOT NULL DEFAULT false,
  -- Badges shown by name, in the order they were picked.
  top         text[] NOT NULL DEFAULT '{}',
  -- The person was asked once, with their first invitation, whether it shows the crest and badges.
  asked       boolean NOT NULL DEFAULT false,
  -- Kept as it is, because the person copies it again; it opens only what they show anyway.
  link        text UNIQUE,
  link_until  timestamptz
);

-- Invitations to the app: a new account with a home of its own. Those to a home are in `invites`.
CREATE TABLE app_invites (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token_hash text NOT NULL UNIQUE,
  created_by bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  used_by    bigint REFERENCES users ON DELETE SET NULL
);
CREATE INDEX app_invites_created_by ON app_invites (created_by);
