import { Controller, Get } from '@nestjs/common';
import { Public } from './auth/auth.guard.js';
import { Db } from './db/db.service.js';

@Controller('health')
export class HealthController {
  constructor(private readonly db: Db) {}

  @Public()
  @Get()
  async health() {
    await this.db.query('SELECT 1');
    return { ok: true };
  }
}
