import { SubscriptionNoticeKind } from '@prisma/client';
import { AiAddonTerms } from '../interfaces/ai-addon-terms.interface.js';
import { SubscriptionNoticeDue } from '../interfaces/subscription-notice-due.interface.js';
import { SubscriptionNoticeCalculator } from './subscription-notice.calculator.js';

/** Three days before the end and on the last day, the nearest one first. */
export const AI_NOTICE_DAYS = [1, 3] as const;

/** When to tell the owners that the trial or the paid term of the AI ends. */
export class AiNoticeCalculator {
  private constructor() {}

  static due(terms: AiAddonTerms, now: Date): SubscriptionNoticeDue | null {
    const { addon, months, isClosed, subscription } = terms;
    if (isClosed || subscription.suspendedAt || addon?.disabledAt) return null;
    // Months after the trial are paid: nothing ends.
    const lastMonth = months.at(-1);
    const anchorAt = lastMonth?.endsAt ?? addon?.trialEndsAt;
    if (!anchorAt || now >= anchorAt) return null;
    const daysBefore = AI_NOTICE_DAYS.find(
      (days) =>
        SubscriptionNoticeCalculator.fireAt(
          anchorAt,
          -days,
          subscription.timezone,
        ) <= now,
    );
    if (!daysBefore) return null;
    return {
      kind: lastMonth
        ? SubscriptionNoticeKind.AI_PERIOD_ENDING
        : SubscriptionNoticeKind.AI_TRIAL_ENDING,
      anchorAt,
      daysBefore,
    };
  }
}
