import { Injectable } from '@nestjs/common';
import { LoyaltyAccountType, LoyaltyEntryKind, Prisma } from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BonusAccountState } from '../interfaces/bonus-account-state.interface.js';
import { BonusAccountTimeline } from '../interfaces/bonus-account-timeline.interface.js';
import { BonusKeyedEntry } from '../interfaces/bonus-keyed-entry.interface.js';
import { BonusNoticeAccount } from '../interfaces/bonus-notice-account.interface.js';
import { BonusNoticeMarks } from '../interfaces/bonus-notice-marks.interface.js';
import { BonusLinesResult } from '../interfaces/bonus-lines-result.interface.js';
import { EntryLine } from '../interfaces/ledger-entry-line.interface.js';
import { PurchaseBonusTotal } from '../interfaces/purchase-bonus-total.interface.js';
import { WriteBonusLinesInput } from '../interfaces/write-bonus-lines-input.interface.js';
import { WrittenBonusLine } from '../interfaces/written-bonus-line.interface.js';
import { BonusAccountsService } from './bonus-accounts.service.js';
import { LoyaltyJournalService } from './loyalty-journal.service.js';

/** Rewards that keep a line even when nothing moves: the forgiven part is on record. */
const REWARD_KINDS: ReadonlySet<LoyaltyEntryKind> = new Set([
  LoyaltyEntryKind.WELCOME,
  LoyaltyEntryKind.REFERRAL,
]);

const TIMELINE_SELECT = {
  id: true,
  brandId: true,
  clientId: true,
  balance: true,
  levelId: true,
  levelReachedOn: true,
  levelReviewOn: true,
  lastActivityOn: true,
  expiringNoticeFor: true,
  levelNoticeFor: true,
  createdAt: true,
} as const satisfies Prisma.LoyaltyAccountSelect;

/**
 * Bonus lines of purchases (docs/loyalty-stage2-api.md, sections 3 and 7): EARN, WELCOME and
 * REFERRAL, signed. A take-off never takes the balance below 0: it is cut to the balance and keeps
 * what it had to take in `requestedAmount`. Every method runs in the caller's transaction; the
 * caller locks the accounts first (`lockForClients`).
 */
@Injectable()
export class BonusLedgerService {
  constructor(
    private readonly db: DatabaseService,
    private readonly accounts: BonusAccountsService,
    private readonly journal: LoyaltyJournalService,
  ) {}

  /**
   * The bonus accounts of these clients that exist, locked FOR UPDATE in id order, by client id.
   * A purchase sync locks every account it may touch with this first; an account it creates later
   * is new and held by nobody else.
   */
  async lockForClients(
    brandId: string,
    clientIds: readonly string[],
  ): Promise<Map<string, BonusAccountState>> {
    requireTransaction();
    const ids = [...new Set(clientIds)];
    if (!ids.length) return new Map();
    const rows = await this.db.$queryRaw<
      Array<{ clientId: string; balance: Prisma.Decimal }>
    >`
      SELECT "clientId", "balance" FROM "LoyaltyAccount"
      WHERE "brandId" = ${brandId} AND "type" = 'BONUS' AND "clientId" IN (${Prisma.join(ids)})
      ORDER BY "id"
      FOR UPDATE`;
    if (!rows.length) return new Map();
    const levels = await this.accounts.levelsOf(
      brandId,
      rows.map((row) => row.clientId),
    );
    return new Map(
      rows.map((row) => [
        row.clientId,
        { ...levels.get(row.clientId)!, balance: Number(row.balance) },
      ]),
    );
  }

  /**
   * Signed bonus lines of one client: a plus as asked less `repay`, a take-off cut to the balance.
   * A line that moves nothing is written only for WELCOME and REFERRAL (their forgiven part lives in
   * `requestedAmount`). The account is created for a plus; without one a take-off writes nothing.
   */
  async writeLines(input: WriteBonusLinesInput): Promise<BonusLinesResult> {
    requireTransaction();
    const existing = await this.db.loyaltyAccount.findFirst({
      where: {
        brandId: input.brandId,
        clientId: input.clientId,
        type: LoyaltyAccountType.BONUS,
      },
      select: { id: true, balance: true },
    });
    let accountId = existing?.id ?? null;
    let balance = existing?.balance.toNumber() ?? 0;
    if (!accountId && input.lines.some((line) => line.amount > 0)) {
      // A concurrent first write may have made the account meanwhile: read what it holds.
      accountId = (
        await this.accounts.ensure(
          input.brandId,
          input.clientId,
          input.currency,
        )
      ).id;
      const created = await this.db.loyaltyAccount.findUniqueOrThrow({
        where: { id: accountId },
        select: { balance: true },
      });
      balance = created.balance.toNumber();
    }
    const written: WrittenBonusLine[] = [];
    const entries: EntryLine[] = [];
    for (const line of input.lines) {
      const amount =
        accountId === null
          ? 0
          : line.amount >= 0
            ? line.amount - Math.min(Math.max(line.repay ?? 0, 0), line.amount)
            : -Math.min(-line.amount, balance);
      written.push({ kind: line.kind, amount, requested: line.amount });
      if (accountId === null || line.amount === 0) continue;
      if (amount === 0 && !REWARD_KINDS.has(line.kind)) continue;
      balance += amount;
      entries.push({
        kind: line.kind,
        amount: new Prisma.Decimal(amount),
        balanceAfter: new Prisma.Decimal(balance),
        purchaseId: line.purchaseId ?? null,
        referredClientId: line.referredClientId ?? null,
        idempotencyKey: line.idempotencyKey ?? null,
        requestedAmount:
          amount === line.amount ? null : new Prisma.Decimal(line.amount),
      });
    }
    if (accountId && entries.length) {
      await this.journal.writeEntries(
        { id: accountId, issuedAt: null },
        entries,
        input.meta,
      );
      await this.db.loyaltyAccount.update({
        where: { id: accountId },
        data: { balance },
      });
    }
    return { accountId, balance, lines: written };
  }

  /** Net bonus lines of a purchase per account, kind and referred client. */
  async purchaseTotals(purchaseId: string): Promise<PurchaseBonusTotal[]> {
    const lines = await this.db.loyaltyEntry.findMany({
      where: { purchaseId },
      select: {
        accountId: true,
        kind: true,
        referredClientId: true,
        amount: true,
        requestedAmount: true,
        account: { select: { clientId: true } },
      },
    });
    const totals = new Map<string, PurchaseBonusTotal>();
    for (const line of lines) {
      const key = [line.accountId, line.kind, line.referredClientId ?? ''].join(
        '|',
      );
      const total = totals.get(key) ?? {
        accountId: line.accountId,
        clientId: line.account.clientId!,
        kind: line.kind,
        referredClientId: line.referredClientId,
        amount: 0,
        intended: 0,
      };
      total.amount += line.amount.toNumber();
      total.intended += (line.requestedAmount ?? line.amount).toNumber();
      totals.set(key, total);
    }
    return [...totals.values()];
  }

  /**
   * One reward on the account (WELCOME; REFERRAL for one referred client) over all purchases:
   * `intended` - the net the lines asked for, `forgiven` - what the client kept beyond it.
   */
  async rewardNet(
    accountId: string,
    kind: LoyaltyEntryKind,
    referredClientId: string | null = null,
  ): Promise<{ intended: number; forgiven: number }> {
    const lines = await this.db.loyaltyEntry.findMany({
      where: {
        accountId,
        kind,
        ...(referredClientId ? { referredClientId } : {}),
      },
      select: { amount: true, requestedAmount: true },
    });
    let amount = 0;
    let intended = 0;
    for (const line of lines) {
      amount += line.amount.toNumber();
      intended += (line.requestedAmount ?? line.amount).toNumber();
    }
    return { intended, forgiven: Math.max(0, amount - intended) };
  }

  /**
   * Referral rewards of the account granted in [from, to) that still stand: referred clients whose
   * REFERRAL lines net above 0 and whose last plus falls in the range.
   */
  async referralRewardsIn(
    accountId: string,
    from: Date,
    to: Date,
  ): Promise<number> {
    const lines = await this.db.loyaltyEntry.findMany({
      where: {
        accountId,
        kind: LoyaltyEntryKind.REFERRAL,
        referredClientId: { not: null },
      },
      select: {
        referredClientId: true,
        amount: true,
        requestedAmount: true,
        occurredAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    const byClient = new Map<string, { net: number; grantedAt: Date | null }>();
    for (const line of lines) {
      const row = byClient.get(line.referredClientId!) ?? {
        net: 0,
        grantedAt: null,
      };
      const asked = (line.requestedAmount ?? line.amount).toNumber();
      row.net += asked;
      if (asked > 0) row.grantedAt = line.occurredAt;
      byClient.set(line.referredClientId!, row);
    }
    return [...byClient.values()].filter(
      (row) =>
        row.net > 0 &&
        row.grantedAt &&
        row.grantedAt >= from &&
        row.grantedAt < to,
    ).length;
  }

  /**
   * The reward each of these referred clients brought their referrer while it stands (the net the
   * REFERRAL lines asked for); absent - none.
   */
  async referralRewardAmounts(
    referredClientIds: readonly string[],
  ): Promise<Map<string, number>> {
    if (!referredClientIds.length) return new Map();
    const lines = await this.db.loyaltyEntry.findMany({
      where: {
        kind: LoyaltyEntryKind.REFERRAL,
        referredClientId: { in: [...referredClientIds] },
      },
      select: { referredClientId: true, amount: true, requestedAmount: true },
    });
    const net = new Map<string, number>();
    for (const line of lines)
      net.set(
        line.referredClientId!,
        (net.get(line.referredClientId!) ?? 0) +
          (line.requestedAmount ?? line.amount).toNumber(),
      );
    return new Map([...net].filter(([, amount]) => amount > 0));
  }

  /** The day of the last active purchase of the client: bonuses burn `expiryDays` after it. */
  async setLastActivity(accountId: string, day: string | null): Promise<void> {
    requireTransaction();
    await this.db.loyaltyAccount.update({
      where: { id: accountId },
      data: { lastActivityOn: day && TimeUtils.dateOnly(day) },
    });
  }

  /** The bonus account of the client with its day columns; null without one. */
  async timelineOf(
    brandId: string,
    clientId: string,
  ): Promise<BonusAccountTimeline | null> {
    const row = await this.db.loyaltyAccount.findFirst({
      where: { brandId, clientId, type: LoyaltyAccountType.BONUS },
      select: TIMELINE_SELECT,
    });
    return row && timeline(row);
  }

  /** A bonus account with its client, for a notice; null when it is gone or not a bonus account. */
  async noticeAccount(accountId: string): Promise<BonusNoticeAccount | null> {
    const row = await this.db.loyaltyAccount.findFirst({
      where: { id: accountId, type: LoyaltyAccountType.BONUS },
      select: {
        ...TIMELINE_SELECT,
        client: {
          select: { firstName: true, lastName: true, phone: true, email: true },
        },
      },
    });
    if (!row?.client) return null;
    return { ...timeline(row), client: row.client };
  }

  /** Sets the notice marks: the client was told about this burn day or review day. */
  async markNotices(accountId: string, marks: BonusNoticeMarks): Promise<void> {
    requireTransaction();
    await this.db.loyaltyAccount.update({
      where: { id: accountId },
      data: {
        ...(marks.expiringNoticeFor
          ? { expiringNoticeFor: TimeUtils.dateOnly(marks.expiringNoticeFor) }
          : {}),
        ...(marks.levelNoticeFor
          ? { levelNoticeFor: TimeUtils.dateOnly(marks.levelNoticeFor) }
          : {}),
      },
    });
  }

  /** GRANT and DEDUCT lines written with this request key on the brand's bonus accounts. */
  async keyedEntries(
    brandId: string,
    idempotencyKey: string,
  ): Promise<BonusKeyedEntry[]> {
    const rows = await this.db.loyaltyEntry.findMany({
      where: {
        idempotencyKey,
        kind: { in: [LoyaltyEntryKind.GRANT, LoyaltyEntryKind.DEDUCT] },
        account: { brandId, type: LoyaltyAccountType.BONUS },
      },
      select: {
        accountId: true,
        amount: true,
        balanceAfter: true,
        account: { select: { clientId: true } },
      },
    });
    return rows.map((row) => ({
      clientId: row.account.clientId!,
      accountId: row.accountId,
      amount: row.amount.toNumber(),
      balanceAfter: row.balanceAfter.toNumber(),
    }));
  }
}

function timeline(row: {
  id: string;
  brandId: string;
  clientId: string | null;
  balance: Prisma.Decimal;
  levelId: string | null;
  levelReachedOn: Date | null;
  levelReviewOn: Date | null;
  lastActivityOn: Date | null;
  expiringNoticeFor: Date | null;
  levelNoticeFor: Date | null;
  createdAt: Date;
}): BonusAccountTimeline {
  return { ...row, clientId: row.clientId!, balance: row.balance.toNumber() };
}
