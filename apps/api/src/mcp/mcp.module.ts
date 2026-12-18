import { Module } from '@nestjs/common';
import { InvestmentsModule } from '../investments/investments.module.js';
import { McpController } from './mcp.controller.js';
import { McpTools } from './mcp-tools.service.js';

@Module({ imports: [InvestmentsModule], controllers: [McpController], providers: [McpTools] })
export class McpModule {}
