/** `npm run load:seed -- 10000`: that many invented homes, fully set up, in a database of their own. */
import { cloneHomes } from './clone.mjs';
import { makeHomes } from './homes.mts';
import { create, database, serve } from './server.mjs';

const homes = Number(process.argv[2] ?? 10_000);
if (!Number.isInteger(homes) || homes < 1) throw new Error('Give the number of homes, for example 10000');

const three = database('_three');
await create(three);
const server = await serve(three);
try {
  await makeHomes(server.base);
} finally {
  server.stop();
}
await cloneHomes(three, database(), homes);
