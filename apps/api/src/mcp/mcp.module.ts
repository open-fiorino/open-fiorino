import { Module } from '@nestjs/common';
import { BankModule } from '../bank/bank.module.js';
import { EnvelopesModule } from '../envelopes/envelopes.module.js';
import { InvestmentsModule } from '../investments/investments.module.js';
import { LoansModule } from '../loans/loans.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { ThingsModule } from '../things/things.module.js';
import { DepositsModule } from '../deposits/deposits.module.js';
import { McpController } from './mcp.controller.js';
import { McpTools } from './mcp-tools.service.js';
import { ReadTools } from './read-tools.js';

@Module({
  imports: [
    InvestmentsModule,
    BankModule,
    EnvelopesModule,
    LoansModule,
    ReportsModule,
    ThingsModule,
    DepositsModule,
  ],
  controllers: [McpController],
  providers: [McpTools, ReadTools],
  exports: [ReadTools],
})
export class McpModule {}
