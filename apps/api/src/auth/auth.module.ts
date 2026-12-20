import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AppInvites } from './app-invites.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';

@Module({
  controllers: [AuthController],
  providers: [AppInvites, AuthService, { provide: APP_GUARD, useClass: AuthGuard }],
  exports: [AppInvites, AuthService],
})
export class AuthModule {}
