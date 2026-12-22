import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { auditSnapshotChanges } from '../../audit/utils/audit-snapshot.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import {
  BONUS_LEVEL_MONTHS,
  BONUS_LEVEL_THRESHOLD_MAX,
} from '../constants/loyalty-bonuses.constants.js';
import { LevelChangeReason } from '../enums/level-change-reason.enum.js';
import { BonusProgramUpdated, LevelChanged } from '../events/bonus.events.js';
import { BonusProgramData } from '../interfaces/bonus-program-data.interface.js';
import { BonusProgramView } from '../interfaces/bonus-program-view.interface.js';
import { BonusProgramWithLevels } from '../interfaces/bonus-program-with-levels.interface.js';
import { BrandBonusLocale } from '../program/interfaces/brand-bonus-locale.interface.js';
import { BonusProgramFacade } from '../program/bonus-program.facade.js';
import { addMonthsToDay, levelWindow } from '../rules/bonus-level.rules.js';
import {
  levelsInvalidReason,
  levelThresholdsChanged,
  planLevels,
  programAuditSnapshot,
} from '../rules/bonus-program.rules.js';
import { brandBonusLocale } from '../program/rules/brand-bonus-locale.rules.js';
import { LoyaltyPurchasesService } from './loyalty-purchases.service.js';

/** Advisory lock scope of a program save and of each batch of its level recount. */
export const BONUS_PROGRAM_LOCK = 'bonus-program';

/**
 * The bonus program of a brand and its levels (docs/loyalty-stage2-api.md, section 2). A save
 * writes the whole program; the level recount it may need runs in the subscriber of
 * `loyalty.bonus-program-updated`.
 */
@Injectable()
export class BonusProgramService {
  constructor(
    private readonly db: DatabaseService,
    private readonly programs: BonusProgramFacade,
    private readonly loyalty: LoyaltyFacade,
    private readonly locations: LocationService,
    private readonly purchases: LoyaltyPurchasesService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async get(brandId: string, now = new Date()): Promise<BonusProgramView> {
    const [program, locale] = await Promise.all([
      this.programs.find(brandId),
      this.locale(brandId),
    ]);
    return {
      program,
      currency: locale.currency,
      clientsCount: program
        ? await this.clientsCount(program, locale, now)
        : new Map(),
    };
  }

  async save(
    brandId: string,
    data: BonusProgramData,
    actor: AuditActor,
    now = new Date(),
  ): Promise<BonusProgramView> {
    const locale = await this.locale(brandId);
    if (locale.currencyMixed)
      throw new AppException(
        ErrorCode.LOYALTY_CURRENCY_MIXED,
        HttpStatus.CONFLICT,
      );
    if (data.levels.some((level) => level.threshold.gt(BONUS_LEVEL_THRESHOLD_MAX)))
      throw new AppException(ErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, {
        field: 'threshold',
      });
    await this.db.$transaction(async (tx) => {
      await AdvisoryLock.xact(tx, BONUS_PROGRAM_LOCK, brandId);
      const current = await this.programs.find(brandId, tx);
      const reason = levelsInvalidReason(
        data.levels,
        new Set(current?.levels.map((level) => level.id)),
      );
      if (reason)
        throw new AppException(
          ErrorCode.LOYALTY_LEVELS_INVALID,
          HttpStatus.BAD_REQUEST,
          { reason },
        );
      this.assertCountFrom(current, data.countPurchasesFrom, locale, now);
      const plan = planLevels(current?.levels ?? [], data.levels);
      const cleared = await this.loyalty.clearBonusLevels(tx, plan.deletedIds);
      const { before, after } = await this.programs.replace(
        tx,
        brandId,
        data,
        plan,
        now,
      );
      const enabledChanged = (before?.enabled ?? false) !== after.enabled;
      const thresholdsChanged = levelThresholdsChanged(
        before?.levels ?? [],
        after.levels,
      );
      const countFromChanged =
        before?.countPurchasesFrom.getTime() !== after.countPurchasesFrom.getTime();
      const changes = auditSnapshotChanges(
        before ? programAuditSnapshot(before, locale.currency) : {},
        programAuditSnapshot(after, locale.currency),
      );
      if (changes.length)
        await this.publisher.publish(tx, BonusProgramUpdated, {
          brandId,
          actor,
          subject: { type: AuditEntity.BONUS_PROGRAM, id: brandId },
          data: {
            enabledChanged,
            levelsChanged: thresholdsChanged || countFromChanged,
            notifyLevelUp:
              thresholdsChanged && !enabledChanged && after.enabled,
          },
          audit: {
            entityType: AuditEntity.BONUS_PROGRAM,
            entityId: brandId,
            eventType: AuditEvent.BONUS_PROGRAM_UPDATED,
            actionType: before ? AuditActionType.MODIFY : AuditActionType.CREATE,
            payload: { changes },
          },
        });
      for (const account of cleared)
        await this.publisher.publish(tx, LevelChanged, {
          brandId,
          actor,
          subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.accountId },
          data: {
            accountId: account.accountId,
            fromLevelId: account.levelId,
            toLevelId: null,
            reason: LevelChangeReason.PROGRAM,
            notify: false,
          },
        });
    });
    return this.get(brandId, now);
  }

  /** The locale of the brand's program: zone, currency, active locations. */
  async locale(
    brandId: string,
    db?: Prisma.TransactionClient,
  ): Promise<BrandBonusLocale> {
    return brandBonusLocale(await this.locations.listByBrand(brandId, db));
  }

  /**
   * An unchanged «Учитывать покупки с» is always accepted; a new one must be in
   * [today - 12 months, today] of the brand zone.
   */
  private assertCountFrom(
    current: BonusProgramWithLevels | null,
    countPurchasesFrom: string,
    locale: BrandBonusLocale,
    now: Date,
  ): void {
    if (
      current &&
      TimeUtils.dateOnlyStr(current.countPurchasesFrom) === countPurchasesFrom
    )
      return;
    const today = TimeUtils.zonedDateStr(now, locale.timezone);
    if (
      countPurchasesFrom > today ||
      countPurchasesFrom < addMonthsToDay(today, -BONUS_LEVEL_MONTHS)
    )
      throw new AppException(ErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, {
        field: 'countPurchasesFrom',
      });
  }

  /**
   * Clients per level: accounts with the level; the first level has the clients with purchases in
   * the level window and no level.
   */
  private async clientsCount(
    program: BonusProgramWithLevels,
    locale: BrandBonusLocale,
    now: Date,
  ): Promise<Map<string, number>> {
    const window = levelWindow(
      TimeUtils.zonedDateStr(now, locale.timezone),
      program.countPurchasesFrom,
      locale.timezone,
    );
    const [leveled, buyers] = await Promise.all([
      this.loyalty.leveledBonusAccounts(program.brandId),
      this.purchases.clientIds(program.brandId, window),
    ]);
    const counts = new Map(program.levels.map((level) => [level.id, 0]));
    for (const account of leveled)
      if (account.levelId && counts.has(account.levelId))
        counts.set(account.levelId, counts.get(account.levelId)! + 1);
    const withLevel = new Set(leveled.map((account) => account.clientId));
    const [first] = program.levels;
    if (first)
      counts.set(
        first.id,
        buyers.filter((clientId) => !withLevel.has(clientId)).length,
      );
    return counts;
  }
}
