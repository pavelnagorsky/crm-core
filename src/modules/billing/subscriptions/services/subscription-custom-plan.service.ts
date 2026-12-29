import { Injectable } from '@nestjs/common';
import { SubscriptionEventType } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { SUBSCRIPTION_SUBJECT } from '../../constants/subscription-subject.js';
import { SubscriptionCustomPlanRequested } from '../../events/billing.events.js';
import { BillingActor } from '../../interfaces/billing-actor.interface.js';
import { SubscriptionEventService } from './subscription-event.service.js';
import { SubscriptionService } from './subscription.service.js';

/**
 * Owner request for the «Сеть» plan: the platform picks the terms and sends an invoice. One open
 * request per subscription; the admin closes it by assigning a CUSTOM plan or with a reason.
 */
@Injectable()
export class SubscriptionCustomPlanService {
  constructor(
    private readonly subscriptions: SubscriptionService,
    private readonly events: SubscriptionEventService,
    private readonly publisher: DomainEventPublisher,
    private readonly db: DatabaseService,
  ) {}

  /** Opens the request; an open one stays as it is. False when nothing changed. */
  request(
    brandId: string,
    comment: string | null,
    actor: BillingActor,
    now = new Date(),
  ): Promise<boolean> {
    return this.subscriptions.withLock(brandId, async (subscription) => {
      if (subscription.customPlanRequestedAt) return false;
      await this.db.subscription.update({
        where: { id: subscription.id },
        data: {
          customPlanRequestedAt: now,
          customPlanRequestComment: comment,
        },
      });
      await this.events.record(
        subscription,
        SubscriptionEventType.CUSTOM_PLAN_REQUESTED,
        actor,
        comment ? { comment } : {},
      );
      await this.publisher.publish(SubscriptionCustomPlanRequested, {
        brandId: subscription.brandId,
        actor: BillingActors.audit(actor),
        subject: { type: SUBSCRIPTION_SUBJECT, id: subscription.id },
        data: { subscriptionId: subscription.id, comment },
      });
      return true;
    });
  }

  /** The platform closes the request without a plan. False when none is open. */
  close(
    brandId: string,
    reason: string,
    actor: BillingActor,
  ): Promise<boolean> {
    return this.subscriptions.withLock(brandId, async (subscription) => {
      if (!subscription.customPlanRequestedAt) return false;
      await this.db.subscription.update({
        where: { id: subscription.id },
        data: { customPlanRequestedAt: null, customPlanRequestComment: null },
      });
      await this.events.record(
        subscription,
        SubscriptionEventType.CUSTOM_PLAN_CLOSED,
        actor,
        {
          requestedAt: subscription.customPlanRequestedAt,
          comment: subscription.customPlanRequestComment ?? undefined,
          reason,
        },
      );
      return true;
    });
  }
}
