import { Inject, Injectable } from '@nestjs/common';
import { AiFeature, BillingSettings, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import type { SlidingWindowStore } from '../../../shared/rate-limit/interfaces/sliding-window-store.interface.js';
import { SLIDING_WINDOW_STORE } from '../../../shared/rate-limit/sliding-window-store.token.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BillingSettingsService } from '../../billing/settings/services/billing-settings.service.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { AI_CEILINGS } from '../constants/ai-ceilings.js';
import { SPENDING_TIMEZONE } from '../constants/ai-spending.constants.js';
import { AiPaused } from '../events/ai-allowance.events.js';
import { AiDaySpending } from '../interfaces/ai-day-spending.interface.js';
import { AiScope } from '../interfaces/ai-scope.interface.js';
import { AiSpent } from '../interfaces/ai-spending.interface.js';

const DAY_MS = 24 * 60 * 60_000;

/**
 * What the model costs Klendo and the ceiling of a day: many businesses at once must not spend our money, whatever each
 * of them is allowed. Every feature has its own, so one never stops another. Owns AiSpendingDaily.
 */
@Injectable()
export class AiSpendingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly settings: BillingSettingsService,
    private readonly publisher: DomainEventPublisher,
    @Inject(SLIDING_WINDOW_STORE) private readonly limits: SlidingWindowStore,
  ) {}

  /** After every answer of the model, a failed and a stopped one too: it is paid for. */
  async record(
    { brandId, feature }: AiScope,
    { inputTokens, outputTokens, cost }: AiSpent,
    now = new Date(),
  ): Promise<void> {
    const day = spendingDay(now);
    const spent = { requests: 1, inputTokens, outputTokens, cost };
    await this.db.aiSpendingDaily.upsert({
      where: { day_feature_brandId: { day, feature, brandId } },
      create: { day, feature, brandId, ...spent },
      update: {
        requests: { increment: 1 },
        inputTokens: { increment: inputTokens },
        outputTokens: { increment: outputTokens },
        cost: { increment: cost },
      },
    });
    await this.tellSteps(feature, day);
  }

  /**
   * The feature is paused until midnight: for brands that have not paid first, then for everybody but the administrators
   * of Klendo. Inside a transaction the settings are of that transaction.
   */
  async isOver(
    feature: AiFeature,
    { hasPaid, settings }: { hasPaid: boolean; settings?: BillingSettings },
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<boolean> {
    const { limitField, unpaidShare, paidShare } = AI_CEILINGS[feature];
    const limit = (settings ?? (await this.settings.get()))[limitField];
    const cost = await this.costOf(feature, spendingDay(now), tx);
    return cost.gte(limit * (hasPaid ? paidShare : unpaidShare));
  }

  /** US dollars of a business from the first day of this month of Minsk. */
  async costOfMonth(
    { brandId, feature }: AiScope,
    now = new Date(),
  ): Promise<Prisma.Decimal> {
    const firstDay = `${spendingDay(now).toISOString().slice(0, 7)}-01`;
    const { _sum } = await this.db.aiSpendingDaily.aggregate({
      where: { brandId, feature, day: { gte: new Date(firstDay) } },
      _sum: { cost: true },
    });
    return _sum.cost ?? new Prisma.Decimal(0);
  }

  /** Today's cost and ceiling of every feature, for the health page. */
  async today(now = new Date()): Promise<AiDaySpending[]> {
    const settings = await this.settings.get();
    return Promise.all(
      Object.values(AiFeature).map(async (feature) => {
        const { limitField, unpaidShare, paidShare } = AI_CEILINGS[feature];
        const cost = await this.costOf(feature, spendingDay(now), this.db);
        return {
          feature,
          cost: cost.toNumber(),
          limit: settings[limitField],
          unpaidShare,
          paidShare,
        };
      }),
    );
  }

  private async costOf(
    feature: AiFeature,
    day: Date,
    tx: Prisma.TransactionClient,
  ): Promise<Prisma.Decimal> {
    const { _sum } = await tx.aiSpendingDaily.aggregate({
      where: { day, feature },
      _sum: { cost: true },
    });
    return _sum.cost ?? new Prisma.Decimal(0);
  }

  /** To Klendo, every step of the ceiling once a day. */
  private async tellSteps(feature: AiFeature, day: Date): Promise<void> {
    const { limitField, steps } = AI_CEILINGS[feature];
    const { [limitField]: limit } = await this.settings.get();
    // Turned off by an administrator, there is nothing to tell.
    if (!limit) return;
    const cost = await this.costOf(feature, day, this.db);
    const date = day.toISOString().slice(0, 10);
    for (const { share, step } of steps) {
      const reached = limit * share;
      if (cost.lt(reached)) continue;
      // By the sum: a raised limit is told about again.
      const key = `ai-paused:${feature}:${date}:${reached}`;
      if (!(await this.limits.tryAcquire(key, 1, DAY_MS))) continue;
      await this.db.$transaction((tx) =>
        this.publisher.publish(tx, AiPaused, {
          actor: SYSTEM_ACTOR,
          data: { feature, step, day: date, limit },
        }),
      );
    }
  }
}

/** The calendar day of the ceiling, as a DATE. */
function spendingDay(now: Date): Date {
  return new Date(TimeUtils.zonedDateStr(now, SPENDING_TIMEZONE));
}
