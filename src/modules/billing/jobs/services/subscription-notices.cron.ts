import { Injectable, Logger } from '@nestjs/common';
import {
  SubscriptionNoticeKind,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { ExclusiveCron } from '../../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { SubscriptionNoticeCalculator } from '../../compute/subscription-notice.calculator.js';
import { RenewalConsentService } from '../../payments/renewals/services/renewal-consent.service.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { SubscriptionNoticeService } from '../../subscriptions/services/subscription-notice.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Reminders of plan section 9.2. Each due notice is recorded once and publishes
 * `billing.subscription-notice-due` in the same transaction; the owners' email and the bell are
 * its subscribers.
 */
@Injectable()
export class SubscriptionNoticesCron {
  private readonly logger = new Logger(SubscriptionNoticesCron.name);

  constructor(
    private readonly settings: BillingSettingsService,
    private readonly notices: SubscriptionNoticeService,
    private readonly renewals: RenewalConsentService,
  ) {}

  @ExclusiveCron('0 */15 * * * *')
  async sendNotices(now = new Date()): Promise<number> {
    const settings = await this.settings.get();
    const maxBefore = Math.max(0, ...settings.reminderDaysBefore);
    const candidates = await this.notices.findCandidates(
      // A request extends grace (plan section 4.2), so ACCESS_LIMITED may come later.
      new Date(
        now.getTime() -
          (settings.graceDays + settings.pendingRequestGraceDays + 1) * DAY_MS,
      ),
      new Date(now.getTime() + (maxBefore + 1) * DAY_MS),
    );
    const renewed = await this.renewals.findExpected(
      candidates.map(({ brandId }) => brandId),
      SubscriptionPaymentPurpose.PLAN,
      now,
    );
    let recorded = 0;
    for (const subscription of candidates) {
      const due = SubscriptionNoticeCalculator.due(subscription, settings, now);
      if (!due) continue;
      // The card will be charged by itself, that is what the owners are told about.
      if (
        renewed.has(subscription.brandId) &&
        due.kind !== SubscriptionNoticeKind.ACCESS_LIMITED
      )
        continue;
      try {
        if (await this.notices.record(subscription, due)) recorded++;
      } catch (e: any) {
        this.logger.error(
          `Notice ${due.kind} for brand ${subscription.brandId} failed: ${e.message}`,
          e.stack,
        );
      }
    }
    if (recorded) this.logger.log(`Subscription notices due: ${recorded}`);
    return recorded;
  }
}
