import { Injectable } from '@nestjs/common';
import { AiFeature, Prisma, SubscriptionPaymentPurpose } from '@prisma/client';
import { AiAddonService } from '../../../addons/services/ai-addon.service.js';
import { RenewalTermCalculator } from '../../../compute/renewal-term.calculator.js';
import { RenewalTerm } from '../../../interfaces/renewal-term.interface.js';
import { SubscriptionWithPlan } from '../../../interfaces/subscription-with-plan.interface.js';
import { BillingSettingsService } from '../../../settings/services/billing-settings.service.js';

/** The paid time of the plan or of the AI as it is now, for a charge that has been going on for a while. */
@Injectable()
export class RenewalTermService {
  constructor(
    private readonly settings: BillingSettingsService,
    private readonly addons: AiAddonService,
  ) {}

  async of(
    subscription: SubscriptionWithPlan,
    purpose: SubscriptionPaymentPurpose,
    tx: Prisma.TransactionClient,
    now: Date,
  ): Promise<RenewalTerm | null> {
    if (purpose === SubscriptionPaymentPurpose.PLAN)
      return RenewalTermCalculator.plan(
        subscription,
        (await this.settings.read(tx)).graceDays,
        now,
      );
    return RenewalTermCalculator.ai(
      await this.addons.termsOf(
        subscription,
        AiFeature.CLIENT_BOOKING,
        tx,
        now,
      ),
      now,
    );
  }
}
