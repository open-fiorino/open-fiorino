import { CannotStart } from '../common/cannot-start.js';
import { migrate } from '../db/migrate.js';
import { Place } from './place.js';

/** What a copy before migrations tells the log. */
export interface Told {
  log: (line: string) => void;
  error: (line: string) => void;
}

/**
 * Brings the database up to date, with a copy first when it has data and there is a place for copies. Without the
 * copy nothing changes.
 */
export function migrateWithCopy(place: Place | null, kept: number, told: Told) {
  return migrate(
    place &&
      (async () => {
        try {
          told.log(`a copy before the update: ${(await place.make('update', kept)).name}`);
        } catch (e) {
          told.error(`the copy before the update failed: ${(e as Error).message}`);
          throw new CannotStart(
            'Nothing was changed, as the copy before the update failed. Make room for it, or update once without it: ' +
              'docker compose run --rm app openfiorino migrate --without-copy',
          );
        }
      }),
  );
}

/** The place for copies, or null with the reason given once. */
export async function placeOrNone(log: (line: string) => void): Promise<Place | null> {
  const place = await Place.open();
  if (place instanceof Place) return place;
  log(`no copies of the database are made: ${place.none}`);
  return null;
}
