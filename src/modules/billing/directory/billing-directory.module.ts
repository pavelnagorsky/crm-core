import { Module } from '@nestjs/common';
import { BillingCoreModule } from '../billing-core.module.js';
import { BillingUsageModule } from '../usage/billing-usage.module.js';
import { BillingDirectoryService } from './services/billing-directory.service.js';

/** Billing as the platform admin reads it, for many businesses at once. */
@Module({
  imports: [BillingCoreModule, BillingUsageModule],
  providers: [BillingDirectoryService],
  exports: [BillingDirectoryService],
})
export class BillingDirectoryModule {}
