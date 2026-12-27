import { Injectable } from '@nestjs/common';
import { Subscription } from '@prisma/client';
import { MoneyStep } from '../../interfaces/money-step.type.js';
import { moneyPaidUntil, moneyStep } from '../../rules/platform-money.rules.js';
import { SubscriptionEventService } from './subscription-event.service.js';

/** What of the paid period was paid with money, from the history of the subscriptions. */
@Injectable()
export class SubscriptionMoneyService {
  constructor(private readonly events: SubscriptionEventService) {}

  /**
   * Up to when each business has paid for its plan with money; one without such a payment is absent. `at`: as it was known
   * at that moment. One query for all of them.
   */
  async paidUntil(
    subscriptions: readonly Pick<
      Subscription,
      'id' | 'brandId' | 'trialEndsAt'
    >[],
    at?: Date,
  ): Promise<Map<string, Date>> {
    if (!subscriptions.length) return new Map();
    const steps = new Map<string, MoneyStep[]>();
    const events = await this.events.findMoneyEvents(
      subscriptions.map(({ id }) => id),
      at,
    );
    for (const event of events) {
      const step = moneyStep(event);
      if (!step) continue;
      const known = steps.get(event.brandId);
      if (known) known.push(step);
      else steps.set(event.brandId, [step]);
    }
    const result = new Map<string, Date>();
    for (const { brandId, trialEndsAt } of subscriptions) {
      const paid = moneyPaidUntil(steps.get(brandId) ?? [], trialEndsAt);
      if (paid) result.set(brandId, paid);
    }
    return result;
  }
}
