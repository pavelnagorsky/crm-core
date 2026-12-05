import { certificateValidUntilOf } from '../../loyalty/rules/certificate-columns.rules.js';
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
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { LOYALTY_SYSTEM_ACTOR_NAME } from '../../loyalty/constants/loyalty.constants.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { CertificateExpired } from '../../loyalty/events/loyalty.events.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { isPastValidity } from '../../loyalty/rules/certificate-validity.rules.js';
import { CERTIFICATE_ROW_INCLUDE } from '../constants/certificate-row.include.js';
import { CERTIFICATE_EXPIRY_BATCH_SIZE } from '../constants/loyalty-certificates.constants.js';
import { CertificatesExpiring } from '../events/loyalty-certificates.events.js';
import { CertificateExpiryResult } from '../interfaces/certificate-expiry-result.interface.js';
import { expiredPayload } from '../rules/certificate-audit.rules.js';
import {
  expiringSummary,
  isExpiringNoticeTime,
} from '../rules/certificate-notice.rules.js';
import { expiringWhere } from '../../loyalty/rules/loyalty-expiring.rules.js';
import { CertificateEventsService } from './certificate-events.service.js';
import { CertificateNoticesService } from './certificate-notices.service.js';

const SYSTEM_ACTOR: AuditActor = {
  name: LOYALTY_SYSTEM_ACTOR_NAME,
  role: AuditActorRole.SYSTEM,
};
const TRANSACTION = { maxWait: 5_000, timeout: 30_000 } as const;
const CERTIFICATE = LoyaltyAccountType.CERTIFICATE;

/**
 * Hourly job: expires the certificates whose last day passed in their own zone, and warns the
 * client of the ones that expire within 14 days (once per certificate, from 12:00 of the zone).
 * Accounts go in batches, each in its own transaction under its own lock: one that fails is
 * logged and left for the next run.
 */
@Injectable()
export class CertificateExpiryService {
  private readonly logger = new Logger(CertificateExpiryService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly loyalty: LoyaltyFacade,
    private readonly notices: CertificateNoticesService,
    private readonly events: CertificateEventsService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_HOUR)
  async run(): Promise<void> {
    try {
      const result = await this.runOnce(new Date());
      if (result.expired || result.used || result.notified)
        this.logger.log(
          `certificates: expired=${result.expired} used=${result.used} notified=${result.notified}`,
        );
    } catch (error) {
      this.logger.error(
        'certificate expiry run failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async runOnce(now: Date): Promise<CertificateExpiryResult> {
    const result: CertificateExpiryResult = {
      expired: 0,
      used: 0,
      notified: 0,
    };
    await this.expirePassed(now, result);
    await this.warnExpiring(now, result);
    return result;
  }

  /** ACTIVE accounts past their last day in their zone: EXPIRE, or USED at balance 0. */
  private async expirePassed(
    now: Date,
    result: CertificateExpiryResult,
  ): Promise<void> {
    const timezones = await this.activeTimezones();
    if (!timezones.length) return;
    const where: Prisma.LoyaltyAccountWhereInput = {
      type: CERTIFICATE,
      status: LoyaltyAccountStatus.ACTIVE,
      OR: timezones.map((timezone) => ({
        timezone,
        validUntil: {
          lt: TimeUtils.dateOnly(this.loyalty.accountDay({ timezone }, now)),
        },
      })),
    };
    await this.forEachBatch(where, async (id) => {
      const before = await this.expireOne(id, now);
      if (!before) return;
      if (before.balance.gt(0)) result.expired += 1;
      else result.used += 1;
    });
  }

  /** The account as it was before expiring, or null when nothing changed (extended or used up meanwhile). */
  private async expireOne(
    accountId: string,
    now: Date,
  ): Promise<LoyaltyAccountWithLocations | null> {
    return this.db.$transaction(async (tx) => {
      const account = (await this.loyalty.lockAccounts(tx, [accountId])).get(
        accountId,
      );
      if (
        !account ||
        account.status !== LoyaltyAccountStatus.ACTIVE ||
        !isPastValidity(
          account.validUntil,
          this.loyalty.accountDay(account, now),
        )
      )
        return null;
      // The balance burns at the start of the day after the last valid day, in the account zone.
      const occurredAt = TimeUtils.zonedDateStart(
        TimeUtils.addDaysStr(
          TimeUtils.dateOnlyStr(certificateValidUntilOf(account)),
          1,
        ),
        account.timezone,
      );
      const change = await this.loyalty.expire(tx, accountId, {
        occurredAt,
        actor: SYSTEM_ACTOR,
      });
      if (!change.changed) return null;
      // A balance that burns is a fact for the journal; a used up one only closes.
      if (account.balance.gt(0))
        await this.events.publish(
          tx,
          CertificateExpired,
          { accountId },
          AuditEvent.CERTIFICATE_EXPIRED,
          account,
          SYSTEM_ACTOR,
          expiredPayload(account),
        );
      return account;
    }, TRANSACTION);
  }

  /**
   * ACTIVE accounts with a client and a balance, at most 14 days from the end, past 12:00 of their
   * zone. Grouped by the sale location: a group is told in one transaction that also publishes
   * `CertificatesExpiring` for the certificates whose client was told, so the staff summary
   * commits with the notices it counts and a rerun skips the told ones. A group that fails is
   * retried certificate by certificate, each with its own summary.
   */
  private async warnExpiring(
    now: Date,
    result: CertificateExpiryResult,
  ): Promise<void> {
    const timezones = (await this.activeTimezones()).filter((timezone) =>
      isExpiringNoticeTime(now, timezone),
    );
    if (!timezones.length) return;
    const where: Prisma.LoyaltyAccountWhereInput = {
      type: CERTIFICATE,
      clientId: { not: null },
      balance: { gt: 0 },
      ...expiringWhere(timezones, now),
    };
    const groups = new Map<string, string[]>();
    let cursor: string | undefined;
    for (;;) {
      const batch = await this.db.loyaltyAccount.findMany({
        where: { ...where, ...(cursor ? { id: { gt: cursor } } : {}) },
        select: { id: true, soldLocationId: true, currency: true },
        orderBy: { id: 'asc' },
        take: CERTIFICATE_EXPIRY_BATCH_SIZE,
      });
      if (!batch.length) break;
      for (const row of batch) {
        const key = `${row.soldLocationId}|${row.currency}`;
        groups.set(key, [...(groups.get(key) ?? []), row.id]);
      }
      cursor = batch[batch.length - 1].id;
    }
    for (const ids of groups.values())
      for (let i = 0; i < ids.length; i += CERTIFICATE_EXPIRY_BATCH_SIZE)
        result.notified += await this.warnGroup(
          ids.slice(i, i + CERTIFICATE_EXPIRY_BATCH_SIZE),
          now,
        );
  }

  /** Certificates of one sale location told in one transaction with their summary; how many were told. */
  private async warnGroup(ids: string[], now: Date): Promise<number> {
    try {
      return await this.db.$transaction(async (tx) => {
        const locked = await this.loyalty.lockAccounts(tx, ids);
        const told: LoyaltyAccountWithLocations[] = [];
        for (const id of ids) {
          const account = locked.get(id);
          if (
            !account ||
            account.status !== LoyaltyAccountStatus.ACTIVE ||
            !account.clientId ||
            account.balance.lte(0) ||
            isPastValidity(
              account.validUntil,
              this.loyalty.accountDay(account, now),
            )
          )
            continue;
          const row = await tx.loyaltyAccount.findUniqueOrThrow({
            where: { id },
            include: CERTIFICATE_ROW_INCLUDE,
          });
          const { sms, email } = await this.notices.expiring(row, tx);
          if (sms || email) told.push(account);
        }
        if (told.length)
          await this.publisher.publish(tx, CertificatesExpiring, {
            locationId: told[0].soldLocationId,
            actor: SYSTEM_ACTOR,
            data: expiringSummary(told),
          });
        return told.length;
      }, TRANSACTION);
    } catch (error) {
      this.logger.error(
        `certificate expiring notices failed: accountIds=${ids.join(',')}`,
        error instanceof Error ? error.stack : String(error),
      );
      if (ids.length === 1) return 0;
      let told = 0;
      for (const id of ids) told += await this.warnGroup([id], now);
      return told;
    }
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
        take: CERTIFICATE_EXPIRY_BATCH_SIZE,
      });
      if (!batch.length) return;
      for (const { id } of batch) {
        try {
          await handle(id);
        } catch (error) {
          this.logger.error(
            `certificate expiry failed: accountId=${id}`,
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
      where: { type: CERTIFICATE, status: LoyaltyAccountStatus.ACTIVE },
    });
    return rows.map((row) => row.timezone);
  }
}
