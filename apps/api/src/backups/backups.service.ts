import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { logLine } from '../common/log.js';
import { due, keptOf } from './copies.js';
import { Place } from './place.js';

const HOUR = 60 * 60 * 1000;

/** The daily copy: looked for at the start and every hour, so a failed one is tried again an hour later. */
@Injectable()
export class BackupsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Backups');
  private readonly kept = keptOf(process.env['BACKUPS_KEPT']);
  private place: Place | null = null;
  private timer?: NodeJS.Timeout;
  private running: Promise<void> | null = null;

  async onApplicationBootstrap() {
    if (this.kept === 0) return this.log.log('daily copies of the database are off (BACKUPS_KEPT=0)');
    const place = await Place.open();
    // main.ts has said why there is no place.
    if (!(place instanceof Place)) return;
    this.place = place;
    void this.check();
    this.timer = setInterval(() => void this.check(), HOUR);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  /** Makes the daily copy when it is due. A failure is only logged: the app works without it. */
  check(now = new Date()): Promise<void> {
    if (!this.place || this.running) return this.running ?? Promise.resolve();
    const place = this.place;
    this.running = (async () => {
      try {
        if (!due(await place.list(), now, this.kept)) return;
        this.log.log(
          logLine`daily copy of the database: ${(await place.make('daily', this.kept, now)).name}`,
        );
      } catch (e) {
        this.log.error(logLine`the daily copy of the database failed, next try in an hour: ${e}`);
      }
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }
}
