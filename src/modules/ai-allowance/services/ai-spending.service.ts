import { Inject, Injectable } from '@nestjs/common';
import { AiFeature, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import type { SlidingWindowStore } from '../../../shared/rate-limit/interfaces/sliding-window-store.interface.js';
import { SLIDING_WINDOW_STORE } from '../../../shared/rate-limit/sliding-window-store.token.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BillingSettingsService } from '../../billing/settings/services/billing-settings.service.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { SPENDING_TIMEZONE } from '../constants/ai-spending.constants.js';
import { AiPaused } from '../events/ai-allowance.events.js';
import { AiScope } from '../interfaces/ai-scope.interface.js';
import { AiSpent } from '../interfaces/ai-spending.interface.js';

const DAY_MS = 24 * 60 * 60_000;
/** Of the ceiling: brands that have not paid yet can never stop those that have. */
const UNPAID_SHARE = 0.5;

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
    if (await this.isOver(feature, { hasPaid: true }, this.db, now))
      await this.tellPaused(feature, day);
  }

  /** The feature is paused until midnight: for brands that have not paid first, then for everybody but the administrators of Klendo. */
  async isOver(
    feature: AiFeature,
    { hasPaid }: { hasPaid: boolean },
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<boolean> {
    const { aiDailySpendingLimit } = await this.settings.get();
    const { _sum } = await tx.aiSpendingDaily.aggregate({
      where: { day: spendingDay(now), feature },
      _sum: { cost: true },
    });
    return (_sum.cost ?? new Prisma.Decimal(0)).gte(
      aiDailySpendingLimit * (hasPaid ? 1 : UNPAID_SHARE),
    );
  }

  private async tellPaused(feature: AiFeature, day: Date): Promise<void> {
    const date = day.toISOString().slice(0, 10);
    const { aiDailySpendingLimit } = await this.settings.get();
    // Turned off by an administrator, there is nothing to tell.
    if (!aiDailySpendingLimit) return;
    // A raised limit is told about again.
    const key = `ai-paused:${feature}:${date}:${aiDailySpendingLimit}`;
    if (!(await this.limits.tryAcquire(key, 1, DAY_MS))) return;
    await this.db.$transaction((tx) =>
      this.publisher.publish(tx, AiPaused, {
        actor: SYSTEM_ACTOR,
        data: { feature, day: date, limit: aiDailySpendingLimit },
      }),
    );
  }
}

/** The calendar day of the ceiling, as a DATE. */
function spendingDay(now: Date): Date {
  return new Date(TimeUtils.zonedDateStr(now, SPENDING_TIMEZONE));
}
