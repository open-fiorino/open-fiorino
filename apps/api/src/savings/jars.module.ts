import { Module } from '@nestjs/common';
import { JarsService } from './jars.service.js';

/** Jars apart from the other saving methods, as envelopes give money to them. */
@Module({ providers: [JarsService], exports: [JarsService] })
export class JarsModule {}
