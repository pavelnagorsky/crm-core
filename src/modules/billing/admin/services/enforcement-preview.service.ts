import { Injectable } from '@nestjs/common';
import { ACTIVE_BRAND_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { EnforcementPreview } from '../../interfaces/enforcement-preview.interface.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { SubscriptionAssessmentService } from '../../usage/services/subscription-assessment.service.js';

/** The numbers of the window «Включить блокировку»: the rules as they are, with the blocking on. */
@Injectable()
export class EnforcementPreviewService {
  constructor(
    private readonly subscriptions: SubscriptionService,
    private readonly settings: BillingSettingsService,
    private readonly assessment: SubscriptionAssessmentService,
  ) {}

  async count(now = new Date()): Promise<EnforcementPreview> {
    const [subscriptions, settings] = await Promise.all([
      this.subscriptions.findMany({ brand: ACTIVE_BRAND_WHERE }),
      this.settings.get(),
    ]);
    const assessed = await this.assessment.assess(
      subscriptions,
      { ...settings, enforcementEnabled: true },
      now,
    );
    const all = [...assessed.values()];
    return {
      accessClosed: all.filter(({ view }) => view.isBlocked).length,
      overLimit: all.filter(
        ({ view, overLimit }) => overLimit && !view.isBlocked,
      ).length,
    };
  }
}
