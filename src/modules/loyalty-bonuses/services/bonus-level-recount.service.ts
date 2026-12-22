import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { BONUS_LEVEL_RECOUNT_BATCH } from '../constants/loyalty-bonuses.constants.js';
import { LevelChangeReason } from '../enums/level-change-reason.enum.js';
import { LevelChanged } from '../events/bonus.events.js';
import { BonusLevelRecountInput } from '../interfaces/bonus-level-recount-input.interface.js';
import { BonusProgramFacade } from '../program/bonus-program.facade.js';
import {
  levelForSpend,
  levelReviewDay,
  levelWindow,
} from '../rules/bonus-level.rules.js';
import { BonusNoticeLocationService } from './bonus-notice-location.service.js';
import { BONUS_PROGRAM_LOCK, BonusProgramService } from './bonus-program.service.js';
import { LoyaltyPurchasesService } from './loyalty-purchases.service.js';

/**
 * Level recount after a program save or a switch-on (docs/loyalty-stage2-api.md, section 4):
 * clients with purchases in the level window whose sum gives a higher level than they have are
 * raised. Nobody goes down here. Batches of 100 clients, each in its own transaction under the
 * program lock, so a save between batches is seen by the next one; a repeated run changes nothing.
 */
@Injectable()
export class BonusLevelRecountService {
  constructor(
    private readonly db: DatabaseService,
    private readonly programs: BonusProgramFacade,
    private readonly programService: BonusProgramService,
    private readonly loyalty: LoyaltyFacade,
    private readonly purchases: LoyaltyPurchasesService,
    private readonly publisher: DomainEventPublisher,
    private readonly noticeLocations: BonusNoticeLocationService,
  ) {}

  async recount(input: BonusLevelRecountInput): Promise<void> {
    const locale = await this.programService.locale(input.brandId);
    const today = TimeUtils.zonedDateStr(input.now, locale.timezone);
    let after: string | null = null;
    do
      after = await withTransactionRetry('bonus-level-recount', () =>
        this.db.$transaction(async (tx) => {
          await AdvisoryLock.xact(tx, BONUS_PROGRAM_LOCK, input.brandId);
          const program = await this.programs.find(input.brandId, tx);
          if (!program?.enabled || program.levels.length < 2) return null;
          const window = levelWindow(
            today,
            program.countPurchasesFrom,
            locale.timezone,
          );
          const page = await this.purchases.spendPage(
            tx,
            input.brandId,
            window,
            after,
            BONUS_LEVEL_RECOUNT_BATCH,
          );
          const current = await this.loyalty.bonusLevelsOf(
            tx,
            input.brandId,
            page.map((row) => row.clientId),
          );
          const rank = new Map(
            program.levels.map((level) => [level.id, level.sortOrder]),
          );
          for (const { clientId, spend } of page) {
            const target = levelForSpend(program.levels, spend);
            const levelId = current.get(clientId)?.levelId ?? null;
            if (target.sortOrder <= (levelId ? (rank.get(levelId) ?? 0) : 0))
              continue;
            const before = await this.loyalty.setBonusLevel(tx, {
              brandId: input.brandId,
              clientId,
              currency: locale.currency,
              levelId: target.id,
              reachedOn: today,
              reviewOn: levelReviewDay(today),
            });
            await this.publisher.publish(tx, LevelChanged, {
              brandId: input.brandId,
              // The notice goes from this location, as the daily review sends it.
              locationId: await this.noticeLocations.locationFor(
                tx,
                input.brandId,
                clientId,
                locale,
              ),
              actor: input.actor,
              subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: before.accountId },
              data: {
                accountId: before.accountId,
                fromLevelId: before.levelId,
                toLevelId: target.id,
                reason: LevelChangeReason.PROGRAM,
                notify: input.notify,
              },
            });
          }
          return page.length === BONUS_LEVEL_RECOUNT_BATCH
            ? page[page.length - 1].clientId
            : null;
        }),
      );
    while (after);
  }
}
