import { RenewalProblem } from '@prisma/client';
import { AiAddonTerms } from '../interfaces/ai-addon-terms.interface.js';
import { RenewalTerm } from '../interfaces/renewal-term.interface.js';
import { SubscriptionWithPlan } from '../interfaces/subscription-with-plan.interface.js';
import { AiAddonTermCalculator } from './ai-addon-term.calculator.js';
import { SubscriptionStateCalculator } from './subscription-state.calculator.js';

/** Until when it is paid and until when a card may still be charged. Null: nothing has been paid yet. */
export class RenewalTermCalculator {
  private constructor() {}

  static plan(
    subscription: SubscriptionWithPlan,
    graceDays: number,
    now: Date,
  ): RenewalTerm | null {
    if (!subscription.paidUntil) return null;
    const graceEndsAt = SubscriptionStateCalculator.graceEndsAt(
      subscription,
      graceDays,
    );
    return {
      periodEnd: subscription.accessEndsAt,
      graceEndsAt,
      problem:
        subscription.suspendedAt || now >= graceEndsAt
          ? RenewalProblem.CLOSED
          : null,
    };
  }

  static ai(terms: AiAddonTerms, now: Date): RenewalTerm | null {
    const { subscription, addon, months, isClosed } = terms;
    const graceEndsAt = AiAddonTermCalculator.graceEndsAt(terms);
    if (!graceEndsAt) return null;
    const isOver = isClosed || subscription.suspendedAt || now >= graceEndsAt;
    const off = addon?.disabledAt ? RenewalProblem.AI_OFF : null;
    return {
      periodEnd: months.at(-1)!.endsAt,
      graceEndsAt,
      problem: isOver ? RenewalProblem.CLOSED : off,
    };
  }
}
