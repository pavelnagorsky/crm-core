import { Module } from '@nestjs/common';
import { BillingCoreModule } from '../../billing-core.module.js';
import { BillingWebhooksController } from './controllers/billing-webhooks.controller.js';

/** HTTP for the payment providers. */
@Module({
  imports: [BillingCoreModule],
  controllers: [BillingWebhooksController],
})
export class BillingWebhooksModule {}
