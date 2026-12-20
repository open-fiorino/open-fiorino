/** Loaded into a server by `npm run coverage:all`: a signal would end it before Node writes what ran. */
import { takeCoverage } from 'node:v8';

process.on('SIGTERM', () => takeCoverage());
