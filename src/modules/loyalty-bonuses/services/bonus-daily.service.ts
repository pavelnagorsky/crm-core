import { Injectable, Logger } from '@nestjs/common';
import { LoyaltyAccountType, LoyaltyEntryKind, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AdvisoryLock } from '../../../shared/database/advisory-lock.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { BonusLedgerFacade } from '../../loyalty/bonus-ledger.facade.js';
import { BonusNoticeAccount } from '../../loyalty/interfaces/bonus-notice-account.interface.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { BONUS_SYSTEM_ACTOR } from '../constants/bonus-system-actor.js';
import {
  BONUS_DAILY_BATCH,
  BONUS_EXPIRY_HOUR,
  BONUS_NOTICE_DAYS,
  BONUS_NOTICE_HOUR,
} from '../constants/loyalty-bonuses.constants.js';
import { LevelChangeReason } from '../enums/level-change-reason.enum.js';
import {
  BonusesExpired,
  BonusesExpiring,
  LevelChanged,
  LevelExpiring,
} from '../events/bonus.events.js';
import { BonusDailyBrand } from '../interfaces/bonus-daily-brand.interface.js';
import { BonusDailyResult } from '../interfaces/bonus-daily-result.interface.js';
import { BonusProgramWithLevels } from '../interfaces/bonus-program-with-levels.interface.js';
import { BonusProgramFacade } from '../program/bonus-program.facade.js';
import { bonusBurnDay } from '../program/rules/bonus-burn.rules.js';
import {
  bonusExpiredPayload,
  bonusExpiryReason,
} from '../rules/bonus-audit.rules.js';
import { dueDay } from '../rules/bonus-daily.rules.js';
import {
  keepRemaining,
  keepWindow,
  levelForSpend,
  levelReviewDay,
  levelWindow,
} from '../rules/bonus-level.rules.js';
import { BonusNoticeLocationService } from './bonus-notice-location.service.js';
import { BONUS_PROGRAM_LOCK, BonusProgramService } from './bonus-program.service.js';
import { LoyaltyPurchasesService } from './loyalty-purchases.service.js';

type Tx = Prisma.TransactionClient;

type Candidate = {
  id: string;
  clientId: string | null;
  balance: Prisma.Decimal;
  lastActivityOn: Date | null;
  createdAt: Date;
  levelReviewOn: Date | null;
  expiringNoticeFor: Date | null;
  levelNoticeFor: Date | null;
};

const CANDIDATE_SELECT = {
  id: true,
  clientId: true,
  balance: true,
  lastActivityOn: true,
  createdAt: true,
  levelReviewOn: true,
  expiringNoticeFor: true,
  levelNoticeFor: true,
} as const satisfies Prisma.LoyaltyAccountSelect;

/**
 * The daily work of the bonus program (docs/loyalty-stage2-api.md, sections 4 and 9), for every
 * brand with the program on, by the clock of the brand zone. From 03:00: bonuses burn after
 * `expiryDays` without visits, levels whose review day came are reviewed. From 12:00: the client
 * hears 14 days ahead that the bonuses burn or that the level ends (once per day, the marks
 * `expiringNoticeFor` and `levelNoticeFor`). A missed hour catches up. Accounts go in batches,
 * each in its own transaction under the shared program lock and its own lock; a failure is logged
 * and left for the next run. Only events are published here: the notices go from their subscriber.
 */
@Injectable()
export class BonusDailyService {
  private readonly logger = new Logger(BonusDailyService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly programs: BonusProgramFacade,
    private readonly programService: BonusProgramService,
    private readonly loyalty: LoyaltyFacade,
    private readonly ledger: BonusLedgerFacade,
    private readonly purchases: LoyaltyPurchasesService,
    private readonly noticeLocations: BonusNoticeLocationService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async runOnce(now: Date): Promise<BonusDailyResult> {
    const result = emptyResult();
    for (const brandId of await this.programs.enabledBrandIds()) {
      try {
        const brand = await this.runBrand(brandId, now);
        result.expired += brand.expired;
        result.reviewed += brand.reviewed;
        result.expiringTold += brand.expiringTold;
        result.levelExpiringTold += brand.levelExpiringTold;
      } catch (error) {
        this.logger.error(
          `bonus daily run failed: brandId=${brandId}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    return result;
  }

  /** The daily work of one brand: expiry, review, then the two notices. */
  async runBrand(brandId: string, now: Date): Promise<BonusDailyResult> {
    const brand = await this.brand(brandId, now);
    if (!brand) return emptyResult();
    return {
      expired: await this.expire(brand),
      reviewed: await this.review(brand),
      expiringTold: await this.tellExpiring(brand),
      levelExpiringTold: await this.tellLevelExpiring(brand),
    };
  }

  private async brand(brandId: string, now: Date): Promise<BonusDailyBrand | null> {
    const [program, locale] = await Promise.all([
      this.programs.find(brandId),
      this.programService.locale(brandId),
    ]);
    if (!program?.enabled || !locale.locationIds.length) return null;
    return {
      brandId,
      program,
      locale,
      expiryDay: dueDay(now, locale.timezone, BONUS_EXPIRY_HOUR),
      noticeDay: dueDay(now, locale.timezone, BONUS_NOTICE_HOUR),
      now,
    };
  }

  // ─── Expiry ───────────────────────────────────────────────────────────────

  /** Accounts whose burn day came: the whole balance goes. */
  private async expire(brand: BonusDailyBrand): Promise<number> {
    const where = this.burnWhere(brand, brand.expiryDay);
    if (!where) return 0;
    return this.forEach(brand, where, (account) => this.expireOne(brand, account.id));
  }

  private expireOne(brand: BonusDailyBrand, accountId: string): Promise<boolean> {
    return this.locked(brand, accountId, async (tx, program, account) => {
      const burnOn = bonusBurnDay(account, program, brand.locale.timezone);
      if (!burnOn || burnOn > brand.expiryDay || program.expiryDays === null) return false;
      const reason = bonusExpiryReason(program.expiryDays);
      const before = account.balance;
      await this.ledger.writeBonusLines(tx, {
        brandId: brand.brandId,
        clientId: account.clientId,
        currency: brand.locale.currency,
        lines: [{ kind: LoyaltyEntryKind.EXPIRE, amount: -before }],
        meta: { occurredAt: brand.now, actor: BONUS_SYSTEM_ACTOR, reason },
      });
      await this.publisher.publish(tx, BonusesExpired, {
        brandId: brand.brandId,
        actor: BONUS_SYSTEM_ACTOR,
        subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.id },
        data: { accountId: account.id, amount: before },
        audit: {
          entityType: AuditEntity.LOYALTY_ACCOUNT,
          entityId: account.id,
          eventType: AuditEvent.BONUS_EXPIRED,
          actionType: AuditActionType.ACTION,
          payload: bonusExpiredPayload(account.client, before, reason),
        },
      });
      return true;
    });
  }

  // ─── Level review ─────────────────────────────────────────────────────────

  /** Levels whose review day came: the level the sum of 12 months gives on that day. */
  private async review(brand: BonusDailyBrand): Promise<number> {
    return this.forEach(
      brand,
      {
        levelId: { not: null },
        levelReviewOn: { lte: TimeUtils.dateOnly(brand.expiryDay) },
      },
      (account) => this.reviewOne(brand, account.id),
    );
  }

  private reviewOne(brand: BonusDailyBrand, accountId: string): Promise<boolean> {
    return this.locked(brand, accountId, async (tx, program, account) => {
      const day = brand.expiryDay;
      if (
        !account.levelId ||
        !account.levelReviewOn ||
        TimeUtils.dateOnlyStr(account.levelReviewOn) > day
      )
        return false;
      const timezone = brand.locale.timezone;
      const spend = await this.purchases.spendOf(
        tx,
        brand.brandId,
        account.clientId,
        levelWindow(day, program.countPurchasesFrom, timezone),
      );
      const target = levelForSpend(program.levels, spend);
      const first = target.sortOrder === 0;
      const currentRank =
        program.levels.find((level) => level.id === account.levelId)?.sortOrder ?? 0;
      await this.loyalty.setBonusLevel(tx, {
        brandId: brand.brandId,
        clientId: account.clientId,
        currency: brand.locale.currency,
        levelId: first ? null : target.id,
        reachedOn: first ? null : day,
        reviewOn: first ? null : levelReviewDay(day),
      });
      const toLevelId = first ? null : target.id;
      if (toLevelId !== account.levelId)
        await this.publisher.publish(tx, LevelChanged, {
          brandId: brand.brandId,
          locationId: await this.noticeLocation(tx, brand, account.clientId),
          actor: BONUS_SYSTEM_ACTOR,
          subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.id },
          data: {
            accountId: account.id,
            fromLevelId: account.levelId,
            toLevelId,
            reason: LevelChangeReason.REVIEW,
            // A review that raises the level tells the client; one that lowers it does not.
            notify: target.sortOrder > currentRank,
          },
        });
      return true;
    });
  }

  // ─── Notices ──────────────────────────────────────────────────────────────

  /** Balances that burn within 14 days after the notice day, told once per burn day. */
  private async tellExpiring(brand: BonusDailyBrand): Promise<number> {
    const last = TimeUtils.addDaysStr(brand.noticeDay, BONUS_NOTICE_DAYS);
    const where = this.burnWhere(brand, last);
    if (!where) return 0;
    return this.forEach(brand, where, (candidate) => {
      const burnOn = this.burnOf(brand, brand.program, candidate);
      if (!burnOn || burnOn <= brand.noticeDay || burnOn > last) return Promise.resolve(false);
      if (candidate.expiringNoticeFor && TimeUtils.dateOnlyStr(candidate.expiringNoticeFor) === burnOn)
        return Promise.resolve(false);
      return this.tellExpiringOne(brand, candidate.id);
    });
  }

  private tellExpiringOne(brand: BonusDailyBrand, accountId: string): Promise<boolean> {
    return this.locked(brand, accountId, async (tx, program, account) => {
      const burnOn = bonusBurnDay(account, program, brand.locale.timezone);
      const last = TimeUtils.addDaysStr(brand.noticeDay, BONUS_NOTICE_DAYS);
      if (!burnOn || burnOn <= brand.noticeDay || burnOn > last) return false;
      if (account.expiringNoticeFor && TimeUtils.dateOnlyStr(account.expiringNoticeFor) === burnOn)
        return false;
      await this.ledger.markBonusNotices(tx, account.id, { expiringNoticeFor: burnOn });
      await this.publisher.publish(tx, BonusesExpiring, {
        brandId: brand.brandId,
        locationId: await this.noticeLocation(tx, brand, account.clientId),
        actor: BONUS_SYSTEM_ACTOR,
        subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.id },
        data: { accountId: account.id, balance: account.balance, burnOn },
      });
      return true;
    });
  }

  /**
   * Levels reviewed within 14 days after the notice day whose client still has to buy to keep
   * them, told once per review day.
   */
  private async tellLevelExpiring(brand: BonusDailyBrand): Promise<number> {
    const last = TimeUtils.addDaysStr(brand.noticeDay, BONUS_NOTICE_DAYS);
    return this.forEach(
      brand,
      {
        levelId: { not: null },
        levelReviewOn: {
          gt: TimeUtils.dateOnly(brand.noticeDay),
          lte: TimeUtils.dateOnly(last),
        },
      },
      (candidate) =>
        candidate.levelNoticeFor &&
        candidate.levelReviewOn &&
        candidate.levelNoticeFor.getTime() === candidate.levelReviewOn.getTime()
          ? Promise.resolve(false)
          : this.tellLevelExpiringOne(brand, candidate.id),
    );
  }

  private tellLevelExpiringOne(brand: BonusDailyBrand, accountId: string): Promise<boolean> {
    return this.locked(brand, accountId, async (tx, program, account) => {
      const level = program.levels.find((candidate) => candidate.id === account.levelId);
      if (!level || !account.levelReviewOn) return false;
      const reviewOn = TimeUtils.dateOnlyStr(account.levelReviewOn);
      const last = TimeUtils.addDaysStr(brand.noticeDay, BONUS_NOTICE_DAYS);
      if (reviewOn <= brand.noticeDay || reviewOn > last) return false;
      if (account.levelNoticeFor && TimeUtils.dateOnlyStr(account.levelNoticeFor) === reviewOn)
        return false;
      const spend = await this.purchases.spendOf(
        tx,
        brand.brandId,
        account.clientId,
        keepWindow(reviewOn, brand.noticeDay, program.countPurchasesFrom, brand.locale.timezone),
      );
      const remaining = keepRemaining(level.threshold, spend);
      if (remaining.lte(0)) return false;
      await this.ledger.markBonusNotices(tx, account.id, { levelNoticeFor: reviewOn });
      await this.publisher.publish(tx, LevelExpiring, {
        brandId: brand.brandId,
        locationId: await this.noticeLocation(tx, brand, account.clientId),
        actor: BONUS_SYSTEM_ACTOR,
        subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.id },
        data: {
          accountId: account.id,
          levelId: level.id,
          reviewOn,
          keepRemaining: MoneyUtils.format(remaining),
        },
      });
      return true;
    });
  }

  // ─── Shared ───────────────────────────────────────────────────────────────

  /**
   * Accounts with a balance whose burn day is at most `day`: every day it is counted from is at
   * most `day - expiryDays`. Null when nothing can burn by then.
   */
  private burnWhere(
    brand: BonusDailyBrand,
    day: string,
  ): Prisma.LoyaltyAccountWhereInput | null {
    const { program, locale } = brand;
    if (program.expiryDays === null) return null;
    const cutoff = TimeUtils.addDaysStr(day, -program.expiryDays);
    if (program.enabledAt && TimeUtils.zonedDateStr(program.enabledAt, locale.timezone) > cutoff)
      return null;
    return {
      balance: { gt: 0 },
      createdAt: { lt: TimeUtils.zonedDateStart(TimeUtils.addDaysStr(cutoff, 1), locale.timezone) },
      OR: [{ lastActivityOn: null }, { lastActivityOn: { lte: TimeUtils.dateOnly(cutoff) } }],
    };
  }

  private burnOf(
    brand: BonusDailyBrand,
    program: BonusProgramWithLevels,
    candidate: Candidate,
  ): string | null {
    return bonusBurnDay(
      { ...candidate, balance: candidate.balance.toNumber() },
      program,
      brand.locale.timezone,
    );
  }

  private noticeLocation(tx: Tx, brand: BonusDailyBrand, clientId: string): Promise<string | null> {
    return this.noticeLocations.locationFor(tx, brand.brandId, clientId, brand.locale);
  }

  /**
   * Runs `handle` for the bonus accounts of the brand matching `where`, a batch at a time by id;
   * returns how many it handled. A failure is logged and skipped.
   */
  private async forEach(
    brand: BonusDailyBrand,
    where: Prisma.LoyaltyAccountWhereInput,
    handle: (candidate: Candidate) => Promise<boolean>,
  ): Promise<number> {
    let done = 0;
    let cursor: string | undefined;
    for (;;) {
      const batch = await this.db.loyaltyAccount.findMany({
        where: {
          ...where,
          brandId: brand.brandId,
          type: LoyaltyAccountType.BONUS,
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        select: CANDIDATE_SELECT,
        orderBy: { id: 'asc' },
        take: BONUS_DAILY_BATCH,
      });
      if (!batch.length) return done;
      for (const candidate of batch) {
        try {
          if (await handle(candidate)) done += 1;
        } catch (error) {
          this.logger.error(
            `bonus daily step failed: accountId=${candidate.id}`,
            error instanceof Error ? error.stack : String(error),
          );
        }
      }
      cursor = batch[batch.length - 1].id;
    }
  }

  /**
   * One account in its own transaction: the shared program lock, the program as it is now (still
   * on), then the account lock and its fresh state. False when the program or the account is gone.
   */
  private locked(
    brand: BonusDailyBrand,
    accountId: string,
    work: (tx: Tx, program: BonusProgramWithLevels, account: BonusNoticeAccount) => Promise<boolean>,
  ): Promise<boolean> {
    return this.db.$transaction(async (tx) => {
      await AdvisoryLock.xactShared(tx, BONUS_PROGRAM_LOCK, brand.brandId);
      const program = await this.programs.find(brand.brandId, tx);
      if (!program?.enabled) return false;
      const unlocked = await this.ledger.bonusNoticeAccount(accountId, tx);
      if (!unlocked) return false;
      await this.ledger.lockBonusAccounts(tx, brand.brandId, [unlocked.clientId]);
      const account = await this.ledger.bonusNoticeAccount(accountId, tx);
      return account ? work(tx, program, account) : false;
    });
  }
}

function emptyResult(): BonusDailyResult {
  return { expired: 0, reviewed: 0, expiringTold: 0, levelExpiringTold: 0 };
}
