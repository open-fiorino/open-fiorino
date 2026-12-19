import { Controller, Get } from '@nestjs/common';
import type { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { User } from '../auth/auth.service.js';
import { ValidQuery } from '../common/zod.js';
import { SearchQuery, SearchService } from './search.service.js';

@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get()
  find(@CurrentUser() user: User, @ValidQuery(SearchQuery) q: z.infer<typeof SearchQuery>) {
    return this.search.search(user, q.q);
  }
}
