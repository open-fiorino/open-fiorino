import { Logger } from '@nestjs/common';
import { logLine } from '../common/log.js';

const log = new Logger('Access');

/**
 * One line of the server's log about signing in or a change of access, with the id of the person it concerns and of
 * whoever did it. Never an e-mail, a password, a code or a token.
 */
export function note(event: string, userId?: number, by?: number): void {
  const who = userId === undefined ? 'unknown person' : `person ${userId}`;
  log.log(logLine`${who}: ${event}${by === undefined || by === userId ? '' : ` (by person ${by})`}`);
}
