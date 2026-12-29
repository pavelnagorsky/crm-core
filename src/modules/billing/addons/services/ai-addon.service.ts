import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, Subscription, SubscriptionEventType } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { isUniqueViolationOf } from '../../../../shared/database/errors/unique-violation.js';
import { ACTIVE_BRAND_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AiAddonTermCalculator } from '../../compute/ai-addon-term.calculator.js';
import { BillingPeriodCalculator } from '../../compute/billing-period.calculator.js';
import { SubscriptionStateCalculator } from '../../compute/subscription-state.calculator.js';
import { AI_FEATURES } from '../../constants/ai-features.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { AiTermsChange } from '../../enums/ai-terms-change.enum.js';
import { AiAddonTerms } from '../../interfaces/ai-addon-terms.interface.js';
import { AiDialogsGift } from '../../interfaces/ai-dialogs-gift.interface.js';
import { AiOwnTerms } from '../../interfaces/ai-own-terms.interface.js';
import { BillingActor } from '../../interfaces/billing-actor.interface.js';
import { PaidAiTerms } from '../../interfaces/paid-ai-terms.interface.js';
import { PaidAiFeature } from '../../interfaces/paid-ai-feature.type.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { SubscriptionEventService } from '../../subscriptions/services/subscription-event.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';

type Tx = Prisma.TransactionClient;

/**
 * The features of the AI paid apart from the plan: the trial, the paid months, own terms. Owns AiAddon and AiAddonPeriod.
 * Every change goes under the lock of the subscription. Read past the cache: a dialogue counts by these rows.
 */
@Injectable()
export class AiAddonService {
  constructor(
    private readonly db: DatabaseService,
    private readonly subscriptions: SubscriptionService,
    private readonly events: SubscriptionEventService,
    private readonly settings: BillingSettingsService,
  ) {}

  /** Null: a business without a subscription. */
  async terms(
    brandId: string,
    feature: PaidAiFeature,
    tx: Tx = this.db,
    now = new Date(),
  ): Promise<AiAddonTerms | null> {
    const subscription = await this.subscriptions.findByBrand(brandId, tx);
    return subscription && this.termsOf(subscription, feature, tx, now);
  }

  /** The same under the lock of the subscription, for a change that depends on them. */
  async lockTerms(
    brandId: string,
    feature: PaidAiFeature,
    tx: Tx,
    now = new Date(),
  ): Promise<AiAddonTerms | null> {
    const subscription = await this.subscriptions.lock(brandId, tx);
    return subscription && this.termsOf(subscription, feature, tx, now);
  }

  async termsOf(
    subscription: SubscriptionWithPlan,
    feature: PaidAiFeature,
    tx: Tx,
    now: Date,
  ): Promise<AiAddonTerms> {
    const { brandId } = subscription;
    const settings = await this.settings.read(tx);
    const addon = await tx.aiAddon.findUnique({
      where: { brandId_feature: { brandId, feature } },
    });
    const months = await tx.aiAddonPeriod.findMany({
      where: { brandId, feature },
      include: { payment: { select: { billingPeriod: true } } },
      orderBy: { startsAt: 'asc' },
    });
    const { isBlocked } = SubscriptionStateCalculator.view(
      subscription,
      settings,
      now,
    );
    return { subscription, settings, isClosed: isBlocked, addon, months };
  }

  /** The person has started a trial, in this business or in another one. */
  async hasTried(userId: string, feature: PaidAiFeature): Promise<boolean> {
    const count = await this.db.aiAddon.count({
      where: { feature, trialUserId: userId },
    });
    return count > 0;
  }

  /** «Попробовать ИИ»: one for a business and one for a person. */
  async startTrial(
    brandId: string,
    feature: PaidAiFeature,
    userId: string,
    now = new Date(),
  ): Promise<void> {
    const { trialDays, trialLimit } = AI_FEATURES[feature];
    try {
      await this.subscriptions.withLock(brandId, async (subscription, tx) => {
        const { addon, months, isClosed } = await this.termsOf(
          subscription,
          feature,
          tx,
          now,
        );
        if (isClosed || addon?.disabledAt)
          throw new AppException(ErrorCode.AI_OFF, HttpStatus.CONFLICT, {
            brandId,
          });
        if (addon?.trialStartedAt || months.length) throw trialUsed();
        const { timezone } = subscription;
        const trial = {
          trialStartedAt: now,
          trialEndsAt: TimeUtils.addDaysInTz(now, trialDays, timezone),
          trialUserId: userId,
        };
        await this.write(brandId, feature, trial, tx);
        await this.events.record(
          subscription,
          SubscriptionEventType.AI_TRIAL_STARTED,
          BillingActors.owner(userId),
          { feature, trialEndsAt: trial.trialEndsAt, dialogs: trialLimit },
          tx,
        );
      });
    } catch (error) {
      // The person has tried it in another business.
      if (isUniqueViolationOf(error, 'trialUserId', 'AiAddon_trial_user_key'))
        throw trialUsed();
      throw error;
    }
  }

  /**
   * The last dialogue of the trial is taken: it ends now and the months paid meanwhile start today. The caller holds the
   * lock of the subscription (`lockTerms`).
   */
  async endTrial(
    { subscription, months }: AiAddonTerms,
    feature: PaidAiFeature,
    tx: Tx,
    now: Date,
  ): Promise<void> {
    const { brandId, timezone } = subscription;
    await this.write(brandId, feature, { trialEndsAt: now }, tx);
    // In turn: a moved month never lands on the start of the next one.
    for (const { id, startsAt, endsAt } of AiAddonTermCalculator.startingToday(
      months,
      now,
      timezone,
    ))
      await tx.aiAddonPeriod.update({
        where: { id },
        data: { startsAt, endsAt },
      });
    await this.changed(
      subscription,
      feature,
      AiTermsChange.TRIAL_SPENT,
      {},
      BillingActors.system(),
      tx,
    );
  }

  /**
   * «Подарить дни»: the trial or the last paid month gets longer. When all of it is over, new days start today with the
   * last pack, or with the dialogues of a trial.
   */
  async giveDays(
    brandId: string,
    feature: PaidAiFeature,
    { days, reason }: { days: number; reason: string },
    actor: BillingActor,
    now = new Date(),
  ): Promise<void> {
    await this.subscriptions.withLock(brandId, async (subscription, tx) => {
      const { timezone } = subscription;
      const terms = await this.termsOf(subscription, feature, tx, now);
      const today = BillingPeriodCalculator.dayStart(now, timezone);
      const after = (from: Date) =>
        TimeUtils.addDaysInTz(from > today ? from : today, days, timezone);
      const last = terms.months.at(-1);
      const graceEndsAt = AiAddonTermCalculator.graceEndsAt(terms);
      let endsAt: Date;
      if (last && graceEndsAt && now < graceEndsAt) {
        endsAt = after(last.endsAt);
        await tx.aiAddonPeriod.update({
          where: { id: last.id },
          data: {
            endsAt,
            // Grace days that have passed are given too.
            giftedDays: {
              increment: SubscriptionStateCalculator.calendarDaysBetween(
                last.endsAt,
                endsAt,
                timezone,
              ),
            },
          },
        });
      } else if (!last && AiAddonTermCalculator.isTrialRunning(terms, now)) {
        endsAt = after(terms.addon!.trialEndsAt!);
        await this.write(brandId, feature, { trialEndsAt: endsAt }, tx);
      } else {
        endsAt = after(today);
        await tx.aiAddonPeriod.create({
          data: {
            brandId,
            feature,
            startsAt: today,
            endsAt,
            giftedDays: days,
            dialogs: last?.dialogs ?? AI_FEATURES[feature].trialLimit,
          },
        });
      }
      await this.changed(
        subscription,
        feature,
        AiTermsChange.DAYS_GIVEN,
        { days, endsAt, reason },
        actor,
        tx,
      );
    });
  }

  /** «Вернуть диалоги» of a paid month, the next one is as it was. The caller holds the lock of the subscription. */
  async giveDialogs(
    { subscription }: AiAddonTerms,
    feature: PaidAiFeature,
    { periodId, dialogs, reason }: AiDialogsGift,
    actor: BillingActor,
    tx: Tx,
  ): Promise<void> {
    if (periodId)
      await tx.aiAddonPeriod.update({
        where: { id: periodId },
        data: { extra: { increment: dialogs } },
      });
    await this.changed(
      subscription,
      feature,
      AiTermsChange.DIALOGS_GIVEN,
      { dialogs, reason },
      actor,
      tx,
    );
  }

  /** The pack agreed for the business, from the next payment, and the switch of support. */
  async setOwnTerms(
    brandId: string,
    feature: PaidAiFeature,
    { pack, enabled, reason }: AiOwnTerms,
    actor: BillingActor,
    now = new Date(),
  ): Promise<void> {
    await this.subscriptions.withLock(brandId, async (subscription, tx) => {
      const { addon } = await this.termsOf(subscription, feature, tx, now);
      await this.write(
        brandId,
        feature,
        {
          customDialogs: pack?.dialogs ?? null,
          customPrice: pack?.price ?? null,
          disabledAt: enabled ? null : (addon?.disabledAt ?? now),
        },
        tx,
      );
      await this.changed(
        subscription,
        feature,
        AiTermsChange.OWN_TERMS,
        {
          dialogs: pack?.dialogs ?? null,
          price: pack?.price ?? null,
          enabled,
          reason,
        },
        actor,
        tx,
      );
    });
  }

  /**
   * What the regular income from the AI is counted by, for the businesses with an unfinished month paid with money. Two
   * queries for all of them.
   */
  async findPaid(
    subscriptions: readonly Pick<Subscription, 'brandId' | 'countryCode'>[],
    feature: PaidAiFeature,
    now = new Date(),
  ): Promise<PaidAiTerms[]> {
    const brandIds = subscriptions.map(({ brandId }) => brandId);
    const [months, addons] = await Promise.all([
      this.db.aiAddonPeriod.findMany({
        where: {
          brandId: { in: brandIds },
          feature,
          endsAt: { gt: now },
          // Gifted days make the month longer, not the payment.
          payment: { periodEnd: { gt: now } },
        },
        select: {
          brandId: true,
          dialogs: true,
          payment: {
            select: { billingPeriod: true, currency: true, amount: true },
          },
        },
        orderBy: { startsAt: 'desc' },
      }),
      this.db.aiAddon.findMany({
        where: { brandId: { in: brandIds }, feature },
        select: { brandId: true, customDialogs: true, customPrice: true },
      }),
    ]);
    // From the last to the first: the first one stays.
    const monthOf = new Map(months.map((month) => [month.brandId, month]));
    const addonOf = new Map(addons.map((addon) => [addon.brandId, addon]));
    return subscriptions.flatMap((subscription) => {
      const month = monthOf.get(subscription.brandId);
      return month?.payment
        ? [
            {
              subscription,
              addon: addonOf.get(subscription.brandId) ?? null,
              month: { ...month, payment: month.payment },
            },
          ]
        : [];
    });
  }

  /** How many businesses have an unfinished month of each size, the months given for free too. */
  async countByPack(
    feature: PaidAiFeature,
    now = new Date(),
    tx: Tx = this.db,
  ): Promise<Map<number, number>> {
    const rows = await tx.aiAddonPeriod.findMany({
      where: { feature, endsAt: { gt: now }, brand: ACTIVE_BRAND_WHERE },
      select: { dialogs: true, brandId: true },
      distinct: ['dialogs', 'brandId'],
    });
    const counts = new Map<number, number>();
    for (const { dialogs } of rows)
      counts.set(dialogs, (counts.get(dialogs) ?? 0) + 1);
    return counts;
  }

  /** Businesses whose trial or a paid month ends inside the window, with their terms. */
  async findEnding(
    feature: PaidAiFeature,
    window: { gt: Date; lte: Date },
    now: Date,
  ): Promise<AiAddonTerms[]> {
    const where = { feature, brand: ACTIVE_BRAND_WHERE };
    const select = { brandId: true };
    const [trials, months] = await Promise.all([
      this.db.aiAddon.findMany({
        where: { ...where, trialEndsAt: window },
        select,
      }),
      this.db.aiAddonPeriod.findMany({
        where: { ...where, endsAt: window },
        select,
      }),
    ]);
    const brandIds = new Set([...trials, ...months].map((row) => row.brandId));
    const found: AiAddonTerms[] = [];
    for (const brandId of brandIds) {
      const terms = await this.terms(brandId, feature, this.db, now);
      if (terms) found.push(terms);
    }
    return found;
  }

  private async write(
    brandId: string,
    feature: PaidAiFeature,
    data: Partial<
      Omit<Prisma.AiAddonUncheckedCreateInput, 'brandId' | 'feature'>
    >,
    tx: Tx,
  ): Promise<void> {
    await tx.aiAddon.upsert({
      where: { brandId_feature: { brandId, feature } },
      create: { brandId, feature, ...data },
      update: data,
    });
  }

  private changed(
    subscription: SubscriptionWithPlan,
    feature: PaidAiFeature,
    change: AiTermsChange,
    details: Record<string, unknown>,
    actor: BillingActor,
    tx: Tx,
  ): Promise<void> {
    return this.events.record(
      subscription,
      SubscriptionEventType.AI_TERMS_CHANGED,
      actor,
      { feature, change, ...details },
      tx,
    );
  }
}

function trialUsed(): AppException {
  return new AppException(ErrorCode.AI_TRIAL_USED, HttpStatus.CONFLICT);
}
