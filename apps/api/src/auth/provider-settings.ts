type Env = Record<string, string | undefined>;

/** The one OpenID Connect provider of the server. */
export interface ProviderSettings {
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** What the button calls it. */
  name: string;
}

export const providerSettings = (env: Env = process.env): ProviderSettings => ({
  issuer: env['OIDC_ISSUER']?.trim() ?? '',
  clientId: env['OIDC_CLIENT_ID']?.trim() ?? '',
  clientSecret: env['OIDC_CLIENT_SECRET']?.trim() ?? '',
  name: env['OIDC_NAME']?.trim() ?? '',
});

/** One sentence about the first setting that is missing or cannot work. */
export function providerLacks(env: Env): string | undefined {
  for (const [key, what] of [
    ['OIDC_ISSUER', 'the address of the provider, exactly as it gives it'],
    ['OIDC_CLIENT_ID', 'the id the provider gave this app'],
    ['OIDC_CLIENT_SECRET', 'the secret the provider gave this app'],
    ['OIDC_NAME', 'the name of the provider people will see on the button'],
  ] as const)
    if (!env[key]?.trim()) return `Set ${key}: ${what}.`;
  const issuer = providerSettings(env).issuer;
  const url = URL.canParse(issuer) ? new URL(issuer) : undefined;
  const loopback = url && /^(localhost|127(\.\d+){3}|\[::1\])$/.test(url.hostname);
  if (
    !url ||
    url.search ||
    url.hash ||
    !(url.protocol === 'https:' || (url.protocol === 'http:' && loopback))
  )
    return `OIDC_ISSUER is "${issuer}". Give an address that begins with https://, such as https://auth.example.com/realms/home.`;
  return undefined;
}
