import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { actionNow } from '../../../shared/time/action-clock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { LOYALTY_ACCOUNT_INCLUDE } from '../constants/loyalty-account.include.js';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { AccountTypePolicy } from '../interfaces/account-type-policy.interface.js';
import { EntryLine } from '../interfaces/ledger-entry-line.interface.js';
import { LedgerPlan } from '../interfaces/ledger-plan.interface.js';
import { LoyaltyAccountWithLocations } from '../interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyEntryMeta } from '../interfaces/loyalty-entry-meta.interface.js';
import { certificateEntryDate } from '../rules/certificate-validity.rules.js';

/**
 * The journal core of every account type (docs/loyalty-stage1-api.md, «Инварианты»): locks in id
 * order, lines appended in exact order, the account state saved with them. Owns the LoyaltyAccount
 * and LoyaltyEntry writes the type ledgers make; private to the loyalty module.
 */
@Injectable()
export class LoyaltyJournalService {
  constructor(private readonly db: DatabaseService) {}

  /** Locks the accounts in id order and reads them; missing ids are absent from the map. */
  async lockAccounts(
    accountIds: readonly string[],
  ): Promise<Map<string, LoyaltyAccountWithLocations>> {
    const ids = await this.lockAccountRows(accountIds);
    if (!ids.length) return new Map();
    const accounts = await this.db.loyaltyAccount.findMany({
      where: { id: { in: ids } },
      include: LOYALTY_ACCOUNT_INCLUDE,
    });
    return new Map(accounts.map((account) => [account.id, account]));
  }

  /** Locks the accounts in id order (SELECT ... FOR UPDATE) without reading them; the sorted ids. */
  async lockAccountRows(accountIds: readonly string[]): Promise<string[]> {
    requireTransaction();
    const ids = [...new Set(accountIds)].sort();
    if (!ids.length) return ids;
    await this.db.$queryRaw`
      SELECT "id" FROM "LoyaltyAccount"
      WHERE "id" IN (${Prisma.join(ids)})
      ORDER BY "id"
      FOR UPDATE
    `;
    return ids;
  }

  /** One account of the policy type, locked; 404 `policy.notFound` for an unknown one or another type. */
  async lock(
    policy: AccountTypePolicy,
    accountId: string,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = (await this.lockAccounts([accountId])).get(accountId);
    if (!account || account.type !== policy.type)
      throw new AppException(policy.notFound, HttpStatus.NOT_FOUND, {
        accountId,
      });
    return account;
  }

  /** occurredAt of the latest line of the account, or null without lines. */
  async latestOccurredAt(accountId: string): Promise<Date | null> {
    const latest = await this.db.loyaltyEntry.aggregate({
      where: { accountId },
      _max: { occurredAt: true },
    });
    return latest._max.occurredAt;
  }

  /** The createdAt of the last EXTEND line, or null. */
  async lastExtendAt(accountId: string): Promise<Date | null> {
    const lastExtend = await this.db.loyaltyEntry.findFirst({
      where: { accountId, kind: LoyaltyEntryKind.EXTEND },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return lastExtend?.createdAt ?? null;
  }

  /**
   * Appends lines in order. createdAt is set here, strictly after the last line of the
   * account, so the journal order is exact even within one transaction (now() is the
   * transaction start in Postgres). occurredAt is never before the ISSUE of the account
   * (`certificateEntryDate`): no line lands in a period before the account existed.
   */
  async writeEntries(
    account: { id: string; issuedAt: Date | null },
    lines: readonly EntryLine[],
    meta: LoyaltyEntryMeta,
  ): Promise<void> {
    requireTransaction();
    if (!lines.length) return;
    const accountId = account.id;
    const occurredAt = certificateEntryDate(account, meta.occurredAt);
    const last = await this.db.loyaltyEntry.findFirst({
      where: { accountId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    const start = Math.max(
      actionNow().getTime(),
      (last?.createdAt.getTime() ?? 0) + 1,
    );
    await this.db.loyaltyEntry.createMany({
      data: lines.map((entry, index) => ({
        accountId,
        kind: entry.kind,
        amount: entry.amount,
        balanceAfter: entry.balanceAfter,
        locationId: meta.locationId ?? null,
        orderId: meta.orderId ?? null,
        bookingId: meta.bookingId ?? null,
        paymentId:
          entry.paymentId !== undefined
            ? entry.paymentId
            : (meta.paymentId ?? null),
        clientId: entry.clientId ?? null,
        validUntilFrom: entry.validUntilFrom ?? null,
        validUntilTo: entry.validUntilTo ?? null,
        refundAmount: entry.refundAmount ?? null,
        counterId: entry.counterId ?? null,
        value: entry.value ?? null,
        bookingItemId: entry.bookingItemId ?? null,
        freezeId: entry.freezeId ?? null,
        idempotencyKey: entry.idempotencyKey ?? null,
        purchaseId: entry.purchaseId ?? null,
        referredClientId: entry.referredClientId ?? null,
        requestedAmount: entry.requestedAmount ?? null,
        reason: meta.reason ?? null,
        occurredAt,
        createdById: meta.actor.id ?? null,
        createdByName: meta.actor.name,
        createdAt: new Date(start + index),
      })),
    });
  }

  /** The balance and status of a plan, with other columns of the change. */
  saveState(
    accountId: string,
    state: LedgerPlan,
    data: Prisma.LoyaltyAccountUncheckedUpdateInput,
  ): Promise<LoyaltyAccountWithLocations> {
    requireTransaction();
    return this.db.loyaltyAccount.update({
      where: { id: accountId },
      data: { ...data, balance: state.balance, status: state.status },
      include: LOYALTY_ACCOUNT_INCLUDE,
    });
  }

  /**
   * The client was told the account ends on `validUntil`: the expiring notice of this last day
   * does not go again. The caller holds the account lock.
   */
  async markExpiringNotice(accountId: string, validUntil: Date): Promise<void> {
    requireTransaction();
    await this.db.loyaltyAccount.update({
      where: { id: accountId },
      data: { expiringNoticeFor: validUntil },
    });
  }
}
