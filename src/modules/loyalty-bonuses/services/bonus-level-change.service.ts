import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { LevelChangeReason } from '../enums/level-change-reason.enum.js';
import { LevelChanged } from '../events/bonus.events.js';
import { BonusSyncScope } from '../interfaces/bonus-sync-scope.interface.js';
import {
  levelForSpend,
  levelReviewDay,
  levelWindow,
} from '../rules/bonus-level.rules.js';
import { LoyaltyPurchasesService } from './loyalty-purchases.service.js';

type Tx = Prisma.TransactionClient;

/**
 * Level moves of a purchase sync (docs/loyalty-stage2-api.md, section 4): a raise when the sum of
 * 12 months reaches a higher threshold, and the rollback of a level a purchase gave when that
 * purchase stops counting. The program must be on with more than one level. The caller holds the
 * shared program lock and the bonus account lock. The daily review is not here.
 */
@Injectable()
export class BonusLevelChangeService {
  constructor(
    private readonly loyalty: LoyaltyFacade,
    private readonly purchases: LoyaltyPurchasesService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** The level by the sum of 12 months, when it is above the current one: LEVEL_UP. */
  async raise(tx: Tx, scope: BonusSyncScope, clientId: string): Promise<void> {
    const state = await this.state(tx, scope, clientId);
    if (!state || state.target.sortOrder <= state.currentRank) return;
    const before = await this.loyalty.setBonusLevel(tx, {
      brandId: scope.brandId,
      clientId,
      currency: scope.locale.currency,
      levelId: state.target.id,
      reachedOn: scope.today,
      reviewOn: levelReviewDay(scope.today),
    });
    await this.publish(tx, scope, before.accountId, before.levelId, state.target.id, LevelChangeReason.PURCHASE, true);
  }

  /**
   * A purchase stopped counting: a level reached on its day or later goes down to what the sum
   * without it gives, the dates kept (the first level has none). No notice.
   */
  async rollback(
    tx: Tx,
    scope: BonusSyncScope,
    clientId: string,
    purchaseAt: Date,
  ): Promise<void> {
    const state = await this.state(tx, scope, clientId);
    if (!state?.current?.levelId || !state.current.levelReachedOn) return;
    const purchaseDay = TimeUtils.zonedDateStr(purchaseAt, scope.locale.timezone);
    if (TimeUtils.dateOnlyStr(state.current.levelReachedOn) < purchaseDay) return;
    if (state.target.sortOrder >= state.currentRank) return;
    const first = state.target.sortOrder === 0;
    const day = (value: Date | null) => (value && !first ? TimeUtils.dateOnlyStr(value) : null);
    const before = await this.loyalty.setBonusLevel(tx, {
      brandId: scope.brandId,
      clientId,
      currency: scope.locale.currency,
      levelId: first ? null : state.target.id,
      reachedOn: day(state.current.levelReachedOn),
      reviewOn: day(state.current.levelReviewOn),
    });
    await this.publish(
      tx,
      scope,
      before.accountId,
      before.levelId,
      first ? null : state.target.id,
      LevelChangeReason.ROLLBACK,
      false,
    );
  }

  /** The level the sum of 12 months gives and the current one; null when levels do not move. */
  private async state(tx: Tx, scope: BonusSyncScope, clientId: string) {
    const program = scope.program;
    if (!program?.enabled || program.levels.length < 2) return null;
    const window = levelWindow(scope.today, program.countPurchasesFrom, scope.locale.timezone);
    const spend = await this.purchases.spendOf(tx, scope.brandId, clientId, window);
    const target = levelForSpend(program.levels, spend);
    const current = (await this.loyalty.bonusLevelsOf(tx, scope.brandId, [clientId])).get(clientId);
    const currentRank =
      program.levels.find((level) => level.id === current?.levelId)?.sortOrder ?? 0;
    return { target, current, currentRank };
  }

  private async publish(
    tx: Tx,
    scope: BonusSyncScope,
    accountId: string,
    fromLevelId: string | null,
    toLevelId: string | null,
    reason: LevelChangeReason,
    notify: boolean,
  ): Promise<void> {
    await this.publisher.publish(tx, LevelChanged, {
      brandId: scope.brandId,
      locationId: scope.purchase.locationId,
      actor: scope.actor,
      subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: accountId },
      data: { accountId, fromLevelId, toLevelId, reason, notify },
    });
  }
}
