import { Module } from '@nestjs/common';
import { RateLimitModule } from '../../shared/rate-limit/rate-limit.module.js';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { AiAllowanceService } from './services/ai-allowance.service.js';
import { AiNoticesService } from './services/ai-notices.service.js';
import { AiSettings } from './services/ai-settings.service.js';
import { AiSpendingService } from './services/ai-spending.service.js';
import { ClientAiAllowanceService } from './services/client-ai-allowance.service.js';
import { ClientGuestUseService } from './services/client-guest-use.service.js';

/**
 * Whether the AI works for a brand, how much of it is left and what it costs. Every feature of the AI goes through it:
 * `AiAllowanceService.take`, or `ClientAiAllowanceService.takeDialog` for a client, before the model,
 * `AiSpendingService.record` after.
 */
@Module({
  imports: [BillingCoreModule, RateLimitModule],
  providers: [
    AiSettings,
    AiAllowanceService,
    AiNoticesService,
    AiSpendingService,
    ClientGuestUseService,
    ClientAiAllowanceService,
  ],
  exports: [
    AiSettings,
    AiAllowanceService,
    AiSpendingService,
    ClientAiAllowanceService,
  ],
})
export class AiAllowanceModule {}
