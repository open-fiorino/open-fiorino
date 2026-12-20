-- Three roles: the administrator (`owner`) changes everything, `importer` uploads and downloads, `viewer` and `child`
-- only look. People who managed the home together with its owner become importers; an administrator can raise them.
ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE invites DROP CONSTRAINT invites_role_check;
UPDATE users SET role = 'importer' WHERE role = 'manager';
UPDATE invites SET role = 'importer' WHERE role = 'manager';
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('owner', 'importer', 'viewer', 'child'));
ALTER TABLE invites ADD CONSTRAINT invites_role_check CHECK (role IN ('owner', 'importer', 'viewer', 'child'));
