import { Injectable, Logger } from '@nestjs/common';
import { AiFeature, SubscriptionPaymentPurpose } from '@prisma/client';
import { ExclusiveCron } from '../../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { AiAddonService } from '../../addons/services/ai-addon.service.js';
import {
  AI_NOTICE_DAYS,
  AiNoticeCalculator,
} from '../../compute/ai-notice.calculator.js';
import { RenewalConsentService } from '../../payments/renewals/services/renewal-consent.service.js';
import { SubscriptionNoticeService } from '../../subscriptions/services/subscription-notice.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Tells the owners that the trial or the paid term of the AI for clients ends, each thing once. */
@Injectable()
export class AiNoticesCron {
  private readonly logger = new Logger(AiNoticesCron.name);

  constructor(
    private readonly addons: AiAddonService,
    private readonly notices: SubscriptionNoticeService,
    private readonly renewals: RenewalConsentService,
  ) {}

  @ExclusiveCron('0 5/15 * * * *')
  async sendNotices(now = new Date()): Promise<number> {
    const ending = await this.addons.findEnding(
      AiFeature.CLIENT_BOOKING,
      {
        gt: now,
        lte: new Date(
          now.getTime() + (Math.max(...AI_NOTICE_DAYS) + 1) * DAY_MS,
        ),
      },
      now,
    );
    const renewed = await this.renewals.findExpected(
      ending.map(({ subscription }) => subscription.brandId),
      SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
      now,
    );
    let recorded = 0;
    for (const terms of ending) {
      const due = AiNoticeCalculator.due(terms, now);
      if (!due) continue;
      const { subscription } = terms;
      if (renewed.has(subscription.brandId)) continue;
      try {
        if (await this.notices.record(subscription, due)) recorded++;
      } catch (e: any) {
        this.logger.error(
          `Notice ${due.kind} for brand ${subscription.brandId} failed: ${e.message}`,
          e.stack,
        );
      }
    }
    if (recorded) this.logger.log(`AI notices due: ${recorded}`);
    return recorded;
  }
}
