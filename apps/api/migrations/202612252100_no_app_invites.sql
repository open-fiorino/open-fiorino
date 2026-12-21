-- Invitations to the app and links to a profile are gone; so is the badge for an invitation that brought data.
DROP TABLE app_invites;
ALTER TABLE public_profiles DROP COLUMN link, DROP COLUMN link_until;
DELETE FROM badge_awards WHERE badge = 'goodAdvice';
UPDATE public_profiles SET top = array_remove(top, 'goodAdvice') WHERE 'goodAdvice' = ANY(top);
