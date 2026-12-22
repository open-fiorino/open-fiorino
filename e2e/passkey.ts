import type { Page } from '@playwright/test';

/** What the virtual device of Chromium knows of one key. */
interface Credential {
  credentialId: string;
  rpId: string;
  signCount: number;
}

/** A device with a finger always on it, in the page: `off` stands for a person who closes the window of the browser. */
export async function device(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  const there = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials;
  return {
    off: () => cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false }),
    on: () => cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true }),
    keys: there as () => Promise<Credential[]>,
    /** Puts the count of signatures of every key back, as in a copy made earlier. */
    rewind: async () => {
      for (const c of await there()) {
        await cdp.send('WebAuthn.removeCredential', { authenticatorId, credentialId: c.credentialId });
        await cdp.send('WebAuthn.addCredential', { authenticatorId, credential: { ...c, signCount: 0 } });
      }
    },
  };
}

/** Asks and answers from the page, so that the answer may be changed or sent again. */
export const answer = (page: Page, url: string, kind: 'get' | 'create' = 'get', body: object = {}) =>
  page.evaluate(
    async ([url, kind, body]) => {
      const options = await (
        await fetch(`/api/${url}/options`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      ).json();
      const made =
        kind === 'get'
          ? await navigator.credentials.get({
              publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options),
            })
          : await navigator.credentials.create({
              publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
            });
      return (made as PublicKeyCredential).toJSON();
    },
    [url, kind, body] as const,
  );
