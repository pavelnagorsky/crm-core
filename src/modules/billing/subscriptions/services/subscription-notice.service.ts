import { Injectable } from '@nestjs/common';
import { Subscription } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_BRAND_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { SYSTEM_ACTOR } from '../../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { SUBSCRIPTION_WITH_PLAN_INCLUDE } from '../../constants/billing-plan-select.js';
import { SUBSCRIPTION_SUBJECT } from '../../constants/subscription-subject.js';
import { SubscriptionNoticeDue as SubscriptionNoticeDueEvent } from '../../events/billing.events.js';
import { SubscriptionNoticeDue } from '../../interfaces/subscription-notice-due.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';

/** Owns SubscriptionNotice: which reminders were already sent (plan section 9.2). */
@Injectable()
export class SubscriptionNoticeService {
  constructor(
    private readonly db: DatabaseService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** Subscriptions of active brands whose access ends inside the notice window. */
  findCandidates(from: Date, to: Date): Promise<SubscriptionWithPlan[]> {
    return this.db.subscription.findMany({
      where: {
        suspendedAt: null,
        accessEndsAt: { gte: from, lte: to },
        brand: ACTIVE_BRAND_WHERE,
      },
      include: SUBSCRIPTION_WITH_PLAN_INCLUDE,
    });
  }

  /**
   * At-most-once key: true when this notice was not sent before. The first record publishes
   * `billing.subscription-notice-due` in the same transaction.
   */
  record(
    subscription: Pick<Subscription, 'id' | 'brandId'>,
    due: SubscriptionNoticeDue,
  ): Promise<boolean> {
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.subscriptionNotice.createMany({
        data: [
          {
            subscriptionId: subscription.id,
            kind: due.kind,
            anchorAt: due.anchorAt,
            daysBefore: due.daysBefore,
          },
        ],
        skipDuplicates: true,
      });
      if (!count) return false;
      await this.publisher.publish(tx, SubscriptionNoticeDueEvent, {
        brandId: subscription.brandId,
        actor: SYSTEM_ACTOR,
        subject: { type: SUBSCRIPTION_SUBJECT, id: subscription.id },
        data: {
          subscriptionId: subscription.id,
          kind: due.kind,
          endsAt: due.anchorAt.toISOString(),
          daysBefore: due.daysBefore,
        },
      });
      return true;
    });
  }
}
