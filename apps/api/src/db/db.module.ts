import { Global, Module } from '@nestjs/common';
import { Lists } from '../common/list.js';
import { Db } from './db.service.js';

@Global()
@Module({ providers: [Db, Lists], exports: [Db, Lists] })
export class DbModule {}
