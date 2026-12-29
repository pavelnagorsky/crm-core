import { Module } from '@nestjs/common';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { BillingOwnerModule } from '../billing/owner/billing-owner.module.js';
import { BillingRenewalsModule } from '../billing/renewals/billing-renewals.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { AiAllowanceModule } from './ai-allowance.module.js';
import { AdminClientAiController } from './controllers/admin-client-ai.controller.js';
import { ClientAiController } from './controllers/client-ai.controller.js';
import { AdminClientAiService } from './services/admin-client-ai.service.js';
import { ClientAiStateService } from './services/client-ai-state.service.js';

/** The AI for clients in the cabinet and in the admin panel: what is left, the trial and the payments. */
@Module({
  imports: [
    AiAllowanceModule,
    BillingCoreModule,
    BillingOwnerModule,
    BillingRenewalsModule,
    BrandModule,
  ],
  controllers: [ClientAiController, AdminClientAiController],
  providers: [ClientAiStateService, AdminClientAiService],
})
export class ClientAiModule {}
