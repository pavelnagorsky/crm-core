import { Injectable } from '@nestjs/common';
import { Prisma, Subscription, SubscriptionNoticeKind } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_BRAND_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { SYSTEM_ACTOR } from '../../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { SUBSCRIPTION_WITH_PLAN_INCLUDE } from '../../constants/billing-plan-select.js';
import { SUBSCRIPTION_SUBJECT } from '../../constants/subscription-subject.js';
import { SubscriptionNoticeDue as SubscriptionNoticeDueEvent } from '../../events/billing.events.js';
import { SubscriptionNoticeDue } from '../../interfaces/subscription-notice-due.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';

/** The anchor of ACCESS_ENDED is the end of the grace days, later than the end of access. */
const ACCESS_NOTICES = [
  SubscriptionNoticeKind.TRIAL_ENDING,
  SubscriptionNoticeKind.PERIOD_ENDING,
  SubscriptionNoticeKind.ACCESS_LIMITED,
  SubscriptionNoticeKind.ACCESS_ENDED,
];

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

  /** By brand: the last reminder about the present end of access. Reminders about earlier ends are left out. */
  async lastAboutPresentEnd(brandIds: string[]): Promise<Map<string, Date>> {
    if (!brandIds.length) return new Map();
    const notices = await this.db.subscriptionNotice.findMany({
      where: {
        subscription: { brandId: { in: brandIds } },
        kind: { in: ACCESS_NOTICES },
      },
      select: {
        anchorAt: true,
        sentAt: true,
        subscription: { select: { brandId: true, accessEndsAt: true } },
      },
      orderBy: { sentAt: 'asc' },
    });
    return new Map(
      notices
        .filter(
          ({ anchorAt, subscription }) => anchorAt >= subscription.accessEndsAt,
        )
        .map(({ sentAt, subscription }) => [subscription.brandId, sentAt]),
    );
  }

  /**
   * At-most-once key: true when this notice was not sent before. The first record publishes
   * `billing.subscription-notice-due` in the same transaction: the one of the caller, if any.
   */
  async record(
    subscription: Pick<Subscription, 'id' | 'brandId'>,
    due: SubscriptionNoticeDue,
    outer?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const write = async (tx: Prisma.TransactionClient) => {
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
      if (count) await this.announce(subscription, due, tx);
      return count > 0;
    };
    return outer ? write(outer) : this.db.$transaction(write);
  }

  /** For a caller who knows by themselves that it was not sent. */
  async announce(
    { id: subscriptionId, brandId }: Pick<Subscription, 'id' | 'brandId'>,
    { kind, anchorAt, daysBefore }: SubscriptionNoticeDue,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.publisher.publish(tx, SubscriptionNoticeDueEvent, {
      brandId,
      actor: SYSTEM_ACTOR,
      subject: { type: SUBSCRIPTION_SUBJECT, id: subscriptionId },
      data: {
        subscriptionId,
        kind,
        endsAt: anchorAt.toISOString(),
        daysBefore,
      },
    });
  }
}
