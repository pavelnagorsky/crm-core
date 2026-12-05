import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import {
  LoyaltyAccountStatus,
  LoyaltyAccountType,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { expiringWhere } from '../../loyalty/rules/loyalty-expiring.rules.js';
import {
  certificateToday,
  isPastValidity,
} from '../../loyalty/rules/certificate-validity.rules.js';
import { ABONEMENT_SYSTEM_ACTOR } from '../constants/abonement-system-actor.js';
import { ABONEMENT_JOB_BATCH_SIZE } from '../constants/loyalty-abonements.constants.js';
import {
  AbonementExpiring,
  AbonementsExpiring,
} from '../events/abonement.events.js';
import { AbonementExpiringCandidate } from '../interfaces/abonement-expiring-candidate.interface.js';
import { AbonementExpiryResult } from '../interfaces/abonement-expiry-result.interface.js';
import {
  abonementsExpiringSummary,
  freeVisits,
  isReminderTime,
} from '../rules/abonement-expiring.rules.js';
import { AbonementReserveService } from './abonement-reserve.service.js';
import { AbonementTermService } from './abonement-term.service.js';

const TRANSACTION = { maxWait: 5_000, timeout: 30_000 } as const;
const ABONEMENT = LoyaltyAccountType.ABONEMENT;

/**
 * Hourly job of abonements (docs/loyalty-stage3-api.md, section 8): starts the terms whose start
 * deadline passed, burns the free visits of terms that ended, and from 12:00 of the account zone
 * reminds the client of a term that ends within 14 days with free visits left (once per last
 * day: a freeze or an extension moves the day and reminds again), with the staff summary of the
 * sale location in the same transaction. Only events are published here; the notices are sent
 * by their subscribers. Accounts go in batches, each under its own lock; a failure is logged and
 * left for the next run.
 */
@Injectable()
export class AbonementExpiryService {
  private readonly logger = new Logger(AbonementExpiryService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly loyalty: LoyaltyFacade,
    private readonly term: AbonementTermService,
    private readonly reserve: AbonementReserveService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_HOUR)
  async run(): Promise<void> {
    try {
      const result = await this.runOnce(new Date());
      if (result.started || result.expired || result.reminded)
        this.logger.log(
          `abonements: started=${result.started} expired=${result.expired} reminded=${result.reminded}`,
        );
    } catch (error) {
      this.logger.error(
        'abonement job failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async runOnce(now: Date): Promise<AbonementExpiryResult> {
    const result: AbonementExpiryResult = { started: 0, expired: 0, reminded: 0 };
    const timezones = await this.activeTimezones();
    if (!timezones.length) return result;
    const today = (timezone: string) =>
      TimeUtils.dateOnly(certificateToday(now, timezone));
    await this.forEachBatch(
      {
        type: ABONEMENT,
        status: LoyaltyAccountStatus.ACTIVE,
        validUntil: null,
        OR: timezones.map((timezone) => ({
          timezone,
          abonement: { validFrom: null, startDeadline: { lt: today(timezone) } },
        })),
      },
      async (id) => {
        if (await this.inTransaction(id, (tx, account) => this.term.startIfDue(tx, account, now)))
          result.started += 1;
      },
    );
    await this.forEachBatch(
      {
        type: ABONEMENT,
        status: LoyaltyAccountStatus.ACTIVE,
        OR: timezones.map((timezone) => ({
          timezone,
          validUntil: { lt: today(timezone) },
        })),
      },
      async (id) => {
        const after = await this.inTransaction(id, (tx, account) =>
          this.term.expireIfDue(tx, account, now),
        );
        if (after) result.expired += 1;
      },
    );
    result.reminded = await this.remind(
      timezones.filter((timezone) => isReminderTime(now, timezone)),
      now,
    );
    return result;
  }

  /**
   * Reminders by sale location: each group is reminded in one transaction that also publishes
   * `loyalty.abonements-expiring` for the abonements reminded, so the summary commits with what
   * it counts. A group that fails is retried abonement by abonement.
   */
  private async remind(timezones: string[], now: Date): Promise<number> {
    if (!timezones.length) return 0;
    const where: Prisma.LoyaltyAccountWhereInput = {
      type: ABONEMENT,
      balance: { gt: 0 },
      ...expiringWhere(timezones, now),
    };
    const groups = new Map<string, string[]>();
    let cursor: string | undefined;
    for (;;) {
      const batch = await this.db.loyaltyAccount.findMany({
        where: { ...where, ...(cursor ? { id: { gt: cursor } } : {}) },
        select: { id: true, soldLocationId: true },
        orderBy: { id: 'asc' },
        take: ABONEMENT_JOB_BATCH_SIZE,
      });
      if (!batch.length) break;
      for (const row of batch)
        groups.set(row.soldLocationId, [
          ...(groups.get(row.soldLocationId) ?? []),
          row.id,
        ]);
      cursor = batch[batch.length - 1].id;
    }
    let reminded = 0;
    for (const [locationId, ids] of groups)
      for (let i = 0; i < ids.length; i += ABONEMENT_JOB_BATCH_SIZE)
        reminded += await this.remindGroup(
          locationId,
          ids.slice(i, i + ABONEMENT_JOB_BATCH_SIZE),
          now,
        );
    return reminded;
  }

  /** Abonements of one sale location reminded with their summary; how many were reminded. */
  private async remindGroup(
    locationId: string,
    ids: string[],
    now: Date,
  ): Promise<number> {
    try {
      return await this.db.$transaction(async (tx) => {
        const locked = await this.loyalty.lockAccounts(tx, ids);
        const reserved = await this.reserve.reserved(ids, tx);
        const counters = await tx.abonementCounter.findMany({
          where: { accountId: { in: ids } },
          select: { id: true, accountId: true, balance: true },
        });
        const told = await this.alreadyReminded(tx, ids);
        const reminded: AbonementExpiringCandidate[] = [];
        for (const id of ids) {
          const account = locked.get(id);
          if (
            !account?.validUntil ||
            account.status !== LoyaltyAccountStatus.ACTIVE ||
            isPastValidity(account.validUntil, certificateToday(now, account.timezone))
          )
            continue;
          const validUntil = TimeUtils.dateOnlyStr(account.validUntil);
          if (told.get(id)?.has(validUntil)) continue;
          const visits = freeVisits(
            counters.filter((counter) => counter.accountId === id),
            reserved,
          );
          if (visits <= 0) continue;
          await this.publisher.publish(tx, AbonementExpiring, {
            brandId: account.brandId,
            locationId,
            actor: ABONEMENT_SYSTEM_ACTOR,
            subject: { type: AuditEntity.LOYALTY_ACCOUNT, id },
            data: { accountId: id, visits, validUntil },
          });
          reminded.push({ accountId: id, visits, validUntil });
        }
        if (reminded.length)
          await this.publisher.publish(tx, AbonementsExpiring, {
            locationId,
            actor: ABONEMENT_SYSTEM_ACTOR,
            data: abonementsExpiringSummary(reminded),
          });
        return reminded.length;
      }, TRANSACTION);
    } catch (error) {
      this.logger.error(
        `abonement reminders failed: accountIds=${ids.join(',')}`,
        error instanceof Error ? error.stack : String(error),
      );
      if (ids.length === 1) return 0;
      let reminded = 0;
      for (const id of ids) reminded += await this.remindGroup(locationId, [id], now);
      return reminded;
    }
  }

  /**
   * The last days each abonement was already reminded of: the reminder event itself is the mark
   * (kept 30 days after delivery, longer than the 14-day window).
   */
  private async alreadyReminded(
    tx: Prisma.TransactionClient,
    ids: string[],
  ): Promise<Map<string, Set<string>>> {
    const events = await tx.domainEvent.findMany({
      where: {
        type: AbonementExpiring.type,
        subjectType: AuditEntity.LOYALTY_ACCOUNT,
        subjectId: { in: ids },
      },
      select: { subjectId: true, data: true },
    });
    const told = new Map<string, Set<string>>();
    for (const event of events) {
      const data = event.data as { validUntil?: unknown } | null;
      if (!event.subjectId || typeof data?.validUntil !== 'string') continue;
      const days = told.get(event.subjectId) ?? new Set<string>();
      days.add(data.validUntil);
      told.set(event.subjectId, days);
    }
    return told;
  }

  /** Runs `work` on the locked account in its own transaction. */
  private inTransaction<T>(
    accountId: string,
    work: (
      tx: Prisma.TransactionClient,
      account: NonNullable<Awaited<ReturnType<LoyaltyFacade['findAccount']>>>,
    ) => Promise<T>,
  ): Promise<T | null> {
    return this.db.$transaction(async (tx) => {
      const account = (await this.loyalty.lockAccounts(tx, [accountId])).get(
        accountId,
      );
      return account ? work(tx, account) : null;
    }, TRANSACTION);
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
        take: ABONEMENT_JOB_BATCH_SIZE,
      });
      if (!batch.length) return;
      for (const { id } of batch) {
        try {
          await handle(id);
        } catch (error) {
          this.logger.error(
            `abonement job failed: accountId=${id}`,
            error instanceof Error ? error.stack : String(error),
          );
        }
      }
      cursor = batch[batch.length - 1].id;
    }
  }

  private async activeTimezones(): Promise<string[]> {
    const rows = await this.db.loyaltyAccount.groupBy({
      by: ['timezone'],
      where: { type: ABONEMENT, status: LoyaltyAccountStatus.ACTIVE },
    });
    return rows.map((row) => row.timezone);
  }
}
