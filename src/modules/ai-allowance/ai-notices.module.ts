import { Module } from '@nestjs/common';
import { BillingCoreModule } from '../billing/billing-core.module.js';
import { BillingMailModule } from '../billing/mail/billing-mail.module.js';
import { BrandModule } from '../brand/brand.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AiNoticeMailSubscriber } from './mail/ai-notice-mail.subscriber.js';

/** Emails about the AI. Apart from the allowance, which modules without mail use. */
@Module({
  imports: [
    BillingCoreModule,
    BillingMailModule,
    BrandModule,
    NotificationsModule,
  ],
  providers: [AiNoticeMailSubscriber],
})
export class AiNoticesModule {}
