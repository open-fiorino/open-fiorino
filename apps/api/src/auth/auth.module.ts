import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessLinks } from './access-links.js';
import { Administration } from './administration.js';
import { AppInvites } from './app-invites.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';

@Module({
  controllers: [AuthController],
  providers: [
    AccessLinks,
    Administration,
    AppInvites,
    AuthService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [Administration, AppInvites, AuthService],
})
export class AuthModule {}
