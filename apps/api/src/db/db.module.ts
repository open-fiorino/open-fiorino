import { Global, Module } from '@nestjs/common';
import { Access } from '../common/access.js';
import { Lists } from '../common/list.js';
import { Db } from './db.service.js';

@Global()
@Module({ providers: [Db, Lists, Access], exports: [Db, Lists, Access] })
export class DbModule {}
