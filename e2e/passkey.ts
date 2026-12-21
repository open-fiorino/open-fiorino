import type { Page } from '@playwright/test';

/** What the virtual device of Chromium knows of one key. */
interface Credential {
  credentialId: string;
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
