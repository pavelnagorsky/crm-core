import { Inject, Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { LoyaltyAccountStatus, LoyaltyAccountType, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AUTOMATIC_BRAND_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyLedgerFacade } from '../../loyalty/loyalty-ledger.facade.js';
import {
  certificateToday,
  isPastValidityAt,
} from '../../loyalty/rules/certificate-validity.rules.js';
import {
  expiringWhere,
  notToldExpiringWhere,
  toldExpiring,
} from '../../loyalty/rules/loyalty-expiring.rules.js';
import {
  LOYALTY_CABINET_TRANSACTION,
  LOYALTY_EXPIRY_BATCH_SIZE,
  LOYALTY_EXPIRY_HANDLERS,
} from '../constants/loyalty-cabinet.constants.js';
import { LoyaltyExpiryOutcome } from '../enums/loyalty-expiry-outcome.enum.js';
import { LoyaltyExpiryHandler } from '../interfaces/loyalty-expiry-handler.interface.js';
import { LoyaltyExpiryResult } from '../interfaces/loyalty-expiry-result.interface.js';
import { isExpiringNoticeTime } from '../rules/loyalty-expiring-notice.rules.js';

const CRON_SCOPE = { brand: AUTOMATIC_BRAND_WHERE } satisfies Prisma.LoyaltyAccountWhereInput;

/**
 * Hourly job of certificates and abonements (docs/loyalty-stage1-api.md, docs/loyalty-stage3-api.md,
 * section 8), the same steps for every type with its handler (`LoyaltyExpiryHandler`):
 * 1. starts the terms due by the clock (an abonement past its start deadline);
 * 2. expires ACTIVE accounts past their last day in their own zone;
 * 3. from 12:00 of the zone tells the client of an account whose last day is at most 14 days away,
 *    once per last day (`expiringNoticeFor`: an extension or a freeze moves the day and tells
 *    again). Accounts of one group (the sale location) are told in one transaction with the staff
 *    summary, so the summary commits with the marks it counts; a group that fails is retried
 *    account by account.
 * Only events are published here; the notices go out from their subscribers. Accounts go in
 * batches, each in its own transaction under its own lock: one that fails is logged and left for
 * the next run.
 */
@Injectable()
export class LoyaltyExpiryJob {
  private readonly logger = new Logger(LoyaltyExpiryJob.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly ledger: LoyaltyLedgerFacade,
    @Inject(LOYALTY_EXPIRY_HANDLERS)
    private readonly handlers: readonly LoyaltyExpiryHandler[],
  ) {}

  @ExclusiveCron(CronExpression.EVERY_HOUR)
  async run(): Promise<void> {
    for (const handler of this.handlers) {
      try {
        const result = await this.runType(handler, new Date(), CRON_SCOPE);
        if (result.started || result.expired || result.used || result.notified)
          this.logger.log(
            `${handler.type}: started=${result.started} expired=${result.expired} used=${result.used} notified=${result.notified}`,
          );
      } catch (error) {
        this.logger.error(
          `${handler.type} expiry run failed`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }

  /**
   * One run for every type, in the order of the handlers: of every brand the job works on, or of `brandId` alone
   * (a history import runs the days it has filled itself).
   */
  async runOnce(
    now: Date,
    brandId?: string,
  ): Promise<Map<LoyaltyAccountType, LoyaltyExpiryResult>> {
    const scope = brandId ? { brandId } : CRON_SCOPE;
    const results = new Map<LoyaltyAccountType, LoyaltyExpiryResult>();
    for (const handler of this.handlers)
      results.set(handler.type, await this.runType(handler, now, scope));
    return results;
  }

  private async runType(
    handler: LoyaltyExpiryHandler,
    now: Date,
    scope: Prisma.LoyaltyAccountWhereInput,
  ): Promise<LoyaltyExpiryResult> {
    const result: LoyaltyExpiryResult = {
      started: 0,
      expired: 0,
      used: 0,
      notified: 0,
    };
    const timezones = await this.activeTimezones(handler.type, scope);
    if (!timezones.length) return result;
    const { start } = handler;
    if (start)
      await this.forEachBatch(
        {
          type: handler.type,
          status: LoyaltyAccountStatus.ACTIVE,
          ...start.where(timezones, now),
          AND: [scope],
        },
        async (id) => {
          if (
            await this.inTransaction(id, (account) => start.run(account, now))
          )
            result.started += 1;
        },
      );
    await this.forEachBatch(
      {
        type: handler.type,
        status: LoyaltyAccountStatus.ACTIVE,
        OR: timezones.map((timezone) => ({
          timezone,
          validUntil: {
            lt: TimeUtils.dateOnly(certificateToday(now, timezone)),
          },
        })),
        AND: [scope],
      },
      async (id) => {
        const outcome = await this.inTransaction(id, (account) =>
          account.status === LoyaltyAccountStatus.ACTIVE &&
          isPastValidityAt(account, now)
            ? handler.expire(account, now)
            : Promise.resolve(null),
        );
        if (outcome === LoyaltyExpiryOutcome.EXPIRED) result.expired += 1;
        if (outcome === LoyaltyExpiryOutcome.USED) result.used += 1;
      },
    );
    result.notified = await this.tellExpiring(
      handler,
      timezones.filter((timezone) => isExpiringNoticeTime(now, timezone)),
      now,
      scope,
    );
    return result;
  }

  /** Accounts to tell, grouped by `expiringGroupKey`, a group in at most a batch per transaction. */
  private async tellExpiring(
    handler: LoyaltyExpiryHandler,
    timezones: readonly string[],
    now: Date,
    scope: Prisma.LoyaltyAccountWhereInput,
  ): Promise<number> {
    if (!timezones.length) return 0;
    const where: Prisma.LoyaltyAccountWhereInput = {
      type: handler.type,
      balance: { gt: 0 },
      ...handler.expiringWhere,
      ...expiringWhere(timezones, now),
      AND: [
        notToldExpiringWhere(this.db.loyaltyAccount.fields.validUntil),
        scope,
      ],
    };
    const groups = new Map<string, string[]>();
    let cursor: string | undefined;
    for (;;) {
      const batch = await this.db.loyaltyAccount.findMany({
        where: { ...where, ...(cursor ? { id: { gt: cursor } } : {}) },
        select: { id: true, soldLocationId: true, currency: true },
        orderBy: { id: 'asc' },
        take: LOYALTY_EXPIRY_BATCH_SIZE,
      });
      if (!batch.length) break;
      for (const row of batch) {
        const key = handler.expiringGroupKey(row);
        groups.set(key, [...(groups.get(key) ?? []), row.id]);
      }
      cursor = batch[batch.length - 1].id;
    }
    let told = 0;
    for (const ids of groups.values())
      for (let i = 0; i < ids.length; i += LOYALTY_EXPIRY_BATCH_SIZE)
        told += await this.tellGroup(
          handler,
          ids.slice(i, i + LOYALTY_EXPIRY_BATCH_SIZE),
          now,
        );
    return told;
  }

  /** One group told in one transaction; how many were told. */
  private async tellGroup(
    handler: LoyaltyExpiryHandler,
    ids: readonly string[],
    now: Date,
  ): Promise<number> {
    try {
      return await this.db.$transaction(async () => {
        const locked = await this.ledger.lockAccounts(ids);
        const due = ids
          .map((id) => locked.get(id))
          .filter(
            (account): account is LoyaltyAccountWithLocations =>
              !!account?.validUntil &&
              account.status === LoyaltyAccountStatus.ACTIVE &&
              !isPastValidityAt(account, now) &&
              !toldExpiring(account),
          );
        return due.length ? handler.tellExpiring(due, now) : 0;
      }, LOYALTY_CABINET_TRANSACTION);
    } catch (error) {
      this.logger.error(
        `${handler.type} expiring notices failed: accountIds=${ids.join(',')}`,
        error instanceof Error ? error.stack : String(error),
      );
      if (ids.length === 1) return 0;
      let told = 0;
      for (const id of ids) told += await this.tellGroup(handler, [id], now);
      return told;
    }
  }

  /** Runs `work` on the locked account in its own transaction; null when it is gone. */
  private inTransaction<T>(
    accountId: string,
    work: (account: LoyaltyAccountWithLocations) => Promise<T>,
  ): Promise<T | null> {
    return this.db.$transaction(async () => {
      const account = (await this.ledger.lockAccounts([accountId])).get(
        accountId,
      );
      return account ? work(account) : null;
    }, LOYALTY_CABINET_TRANSACTION);
  }

  /** Runs `handle` for the ids matching `where`, a batch at a time by id; a failure is logged and skipped. */
  private async forEachBatch(
    where: Prisma.LoyaltyAccountWhereInput,
    handle: (accountId: string) => Promise<void>,
  ): Promise<void> {
    let cursor: string | undefined;
    for (;;) {
      const batch = await this.db.loyaltyAccount.findMany({
        where: { ...where, ...(cursor ? { id: { gt: cursor } } : {}) },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: LOYALTY_EXPIRY_BATCH_SIZE,
      });
      if (!batch.length) return;
      for (const { id } of batch) {
        try {
          await handle(id);
        } catch (error) {
          this.logger.error(
            `loyalty expiry failed: accountId=${id}`,
            error instanceof Error ? error.stack : String(error),
          );
        }
      }
      cursor = batch[batch.length - 1].id;
    }
  }

  /** Zones of the ACTIVE accounts of the type; an account without a sale has none. */
  private async activeTimezones(
    type: LoyaltyAccountType,
    scope: Prisma.LoyaltyAccountWhereInput,
  ): Promise<string[]> {
    const rows = await this.db.loyaltyAccount.groupBy({
      by: ['timezone'],
      where: {
        type,
        status: LoyaltyAccountStatus.ACTIVE,
        timezone: { not: null },
        ...scope,
      },
    });
    return rows.flatMap((row) => (row.timezone ? [row.timezone] : []));
  }
}
