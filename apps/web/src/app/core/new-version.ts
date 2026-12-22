import type { NavigationError } from '@angular/router';

const MARK = 'openfiorino.reloaded';
const LOST = /dynamically imported module|importing a module script failed|module script/i;

/** Whether a screen is missing because the server got a new version after this page was opened. */
export const isLostScreen = (e: unknown) => e instanceof Error && LOST.test(e.message);

/**
 * Opens the address again from the server, which brings the new version. Once in ten seconds: a screen missing for
 * another reason must not reload for ever.
 */
export function openNewVersion(e: NavigationError): void {
  if (!isLostScreen(e.error)) throw e.error;
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(MARK));
    sessionStorage.setItem(MARK, String(Date.now()));
  } catch {
    // Without storage the reload still happens; only the guard is lost.
  }
  if (Date.now() - last < 10_000) throw e.error;
  location.assign(e.url);
}
