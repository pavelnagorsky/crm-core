import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, Subscription, SubscriptionEventType } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { AccessDatesCalculator } from '../../compute/access-dates.calculator.js';
import { BillingPeriodCalculator } from '../../compute/billing-period.calculator.js';
import { AI_FEATURES } from '../../constants/ai-features.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { GRACE_EXTENSION_RESET } from '../../constants/grace-extension-reset.js';
import { SUBSCRIPTION_SUBJECT } from '../../constants/subscription-subject.js';
import { SubscriptionTrialExtended } from '../../events/billing.events.js';
import { BillingActor } from '../../interfaces/billing-actor.interface.js';
import { ComplimentaryLength } from '../../interfaces/complimentary-length.type.js';
import { ProlongInput } from '../../interfaces/prolong-input.interface.js';
import { SubscriptionEventService } from './subscription-event.service.js';
import { PlanAiFeature } from '../../interfaces/plan-ai-feature.type.js';
import { SubscriptionService } from './subscription.service.js';

type Tx = Prisma.TransactionClient;

/** Admin changes outside payments: trial end, country, suspension (plan section 8.3), the own limits of the AI. */
@Injectable()
export class SubscriptionTermsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly subscriptions: SubscriptionService,
    private readonly events: SubscriptionEventService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** The caller has locked the row. An ended trial goes on from today. */
  extendTrial(
    subscription: Subscription,
    length: ComplimentaryLength,
    { days, until, reason, actor }: ProlongInput,
    tx: Tx,
    now = new Date(),
  ): Promise<Subscription> {
    return this.writeTrialEnd(
      subscription,
      this.extendedTrialEnd(subscription, length, now),
      actor,
      tx,
      { days, until, reason },
    );
  }

  /** When a trial made longer would end. */
  extendedTrialEnd(
    subscription: Subscription,
    length: ComplimentaryLength,
    now = new Date(),
  ): Date {
    const { periodStart, periodEnd } = BillingPeriodCalculator.extendedTrial(
      subscription,
      now,
      length,
    );
    if (periodEnd <= periodStart)
      throw new BadRequestException('The period must end after it starts');
    return periodEnd;
  }

  /**
   * Bulk trial extension of subscriptions without payments (plan section 8.3):
   * trialEndsAt = max(trialEndsAt, until). Returns the number of brands.
   */
  async extendTrials(
    until: string,
    reason: string,
    dryRun: boolean,
    actor: BillingActor,
  ): Promise<number> {
    const candidates = await this.db.subscription.findMany({
      where: { paidUntil: null, suspendedAt: null },
      select: { brandId: true, timezone: true, trialEndsAt: true },
    });
    const due = candidates.filter(
      (s) => s.trialEndsAt < TimeUtils.zonedDateStart(until, s.timezone),
    );
    if (dryRun || !due.length) return due.length;

    const changed: string[] = [];
    for (const { brandId } of due) {
      await this.db.$transaction(async (tx) => {
        const subscription = await this.subscriptions.lock(brandId, tx);
        if (!subscription || subscription.paidUntil || subscription.suspendedAt)
          return;
        const newEnd = TimeUtils.zonedDateStart(until, subscription.timezone);
        if (subscription.trialEndsAt >= newEnd) return;
        await this.writeTrialEnd(subscription, newEnd, actor, tx, {
          until,
          reason,
          bulk: true,
        });
        changed.push(brandId);
      });
    }
    await this.subscriptions.invalidateMany(changed);
    return changed.length;
  }

  /** The caller has locked the row and closed the payments with the old prices. */
  async changeCountry(
    subscription: Subscription,
    countryCode: string,
    reason: string,
    actor: BillingActor,
    tx: Tx,
  ): Promise<Subscription> {
    const result = await tx.subscription.update({
      where: { id: subscription.id },
      data: { countryCode },
    });
    await this.events.record(
      subscription,
      SubscriptionEventType.COUNTRY_CHANGED,
      actor,
      { from: subscription.countryCode, to: countryCode, reason },
      tx,
    );
    return result;
  }

  /** Own requests a month of the brand in a feature of the AI; null: as in the plan. */
  setAiLimit(
    brandId: string,
    feature: PlanAiFeature,
    { monthlyLimit, reason }: { monthlyLimit: number | null; reason: string },
    actor: BillingActor,
  ): Promise<Subscription> {
    const { limitField } = AI_FEATURES[feature];
    return this.subscriptions.withLock(brandId, async (subscription, tx) => {
      const result = await tx.subscription.update({
        where: { id: subscription.id },
        data: { [limitField]: monthlyLimit },
      });
      await this.events.record(
        subscription,
        SubscriptionEventType.AI_LIMIT_CHANGED,
        actor,
        {
          feature,
          from: subscription[limitField],
          to: monthlyLimit,
          reason,
        },
        tx,
      );
      return result;
    });
  }

  suspend(
    brandId: string,
    reason: string,
    actor: BillingActor,
    now = new Date(),
  ): Promise<Subscription> {
    return this.subscriptions.withLock(brandId, async (subscription, tx) => {
      if (subscription.suspendedAt) return subscription;
      const result = await tx.subscription.update({
        where: { id: subscription.id },
        data: { suspendedAt: now, suspendReason: reason },
      });
      await this.events.record(
        subscription,
        SubscriptionEventType.SUSPENDED,
        actor,
        { reason },
        tx,
      );
      return result;
    });
  }

  resume(brandId: string, actor: BillingActor): Promise<Subscription> {
    return this.subscriptions.withLock(brandId, async (subscription, tx) => {
      if (!subscription.suspendedAt) return subscription;
      const result = await tx.subscription.update({
        where: { id: subscription.id },
        data: { suspendedAt: null, suspendReason: null },
      });
      await this.events.record(
        subscription,
        SubscriptionEventType.RESUMED,
        actor,
        {
          suspendedAt: subscription.suspendedAt,
          reason: subscription.suspendReason,
        },
        tx,
      );
      return result;
    });
  }

  private async writeTrialEnd(
    subscription: Subscription,
    trialEndsAt: Date,
    actor: BillingActor,
    tx: Tx,
    payload: Record<string, unknown>,
  ): Promise<Subscription> {
    const accessEndsAt = AccessDatesCalculator.accessEndsAt(
      trialEndsAt,
      subscription.paidUntil,
    );
    const updated = await tx.subscription.update({
      where: { id: subscription.id },
      data: {
        trialEndsAt,
        accessEndsAt,
        ...(accessEndsAt.getTime() !== subscription.accessEndsAt.getTime()
          ? GRACE_EXTENSION_RESET
          : {}),
      },
    });
    await this.events.record(
      subscription,
      SubscriptionEventType.TRIAL_EXTENDED,
      actor,
      { ...payload, trialEndsAtBefore: subscription.trialEndsAt, trialEndsAt },
      tx,
    );
    await this.publisher.publish(tx, SubscriptionTrialExtended, {
      brandId: subscription.brandId,
      actor: BillingActors.audit(actor),
      subject: { type: SUBSCRIPTION_SUBJECT, id: subscription.id },
      data: {
        subscriptionId: subscription.id,
        trialEndsAt: trialEndsAt.toISOString(),
      },
    });
    return updated;
  }
}
