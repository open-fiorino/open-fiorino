import { CannotStart } from '../common/cannot-start.js';
import { migrate } from '../db/migrate.js';
import { Place } from './place.js';

/**
 * Brings the database up to date, with a copy first when it has data and there is a place for copies. Without the
 * copy nothing changes.
 */
export function migrateWithCopy(place: Place | null, kept: number, said: (line: string) => void) {
  return migrate(
    place &&
      (async () => {
        try {
          said(`a copy before the update: ${(await place.make('update', kept)).name}`);
        } catch (e) {
          throw new CannotStart(
            `The copy of the database before the update failed, so nothing was changed: ${(e as Error).message}. ` +
              `Make room in ${place.dir}, or update once without a copy: docker compose run --rm app openfiorino migrate --without-copy`,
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
