import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { LoyaltyAccountStatus, LoyaltyAccountType } from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { actionNow } from '../../../shared/time/action-clock.js';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BonusAccountLevel } from '../interfaces/bonus-account-level.interface.js';
import { SetBonusLevelInput } from '../interfaces/set-bonus-level-input.interface.js';

const LEVEL_SELECT = {
  id: true,
  clientId: true,
  levelId: true,
  levelReachedOn: true,
  levelReviewOn: true,
} as const;

/**
 * Bonus accounts (docs/loyalty-stage2-api.md, sections 1 and 4): one per client of a brand, status
 * always ACTIVE, created at the first journal line or the first level above the first one. Here
 * live the account itself and its level columns; bonus lines go through the ledger.
 */
@Injectable()
export class BonusAccountsService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * The bonus account of the client, created when missing, locked FOR UPDATE. The partial unique
   * index (brandId, clientId) settles a race of two first writes.
   */
  async ensure(
    brandId: string,
    clientId: string,
    currency: string,
  ): Promise<{ id: string }> {
    requireTransaction();
    await this.db.$executeRaw`
      INSERT INTO "LoyaltyAccount" ("id", "brandId", "type", "status", "clientId", "balance", "currency", "createdAt", "updatedAt")
      VALUES (${randomUUID()}, ${brandId}, ${LoyaltyAccountType.BONUS}::"LoyaltyAccountType",
              ${LoyaltyAccountStatus.ACTIVE}::"LoyaltyAccountStatus", ${clientId}, 0, ${currency},
              ${actionNow()}::timestamptz AT TIME ZONE 'UTC', now())
      ON CONFLICT ("brandId", "clientId") WHERE "type" = 'BONUS' DO NOTHING`;
    const [account] = await this.db.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "LoyaltyAccount"
      WHERE "brandId" = ${brandId} AND "clientId" = ${clientId} AND "type" = 'BONUS'
      FOR UPDATE`;
    return account;
  }

  /** Level columns of the bonus accounts of these clients, by client id; clients without one are absent. */
  async levelsOf(
    brandId: string,
    clientIds: readonly string[],
  ): Promise<Map<string, BonusAccountLevel>> {
    if (!clientIds.length) return new Map();
    const rows = await this.db.loyaltyAccount.findMany({
      where: {
        brandId,
        type: LoyaltyAccountType.BONUS,
        clientId: { in: [...clientIds] },
      },
      select: LEVEL_SELECT,
    });
    return new Map(rows.map((row) => [row.clientId!, levelOf(row)]));
  }

  /** Clients of the brand with a level above the first one. */
  async leveled(brandId: string): Promise<BonusAccountLevel[]> {
    const rows = await this.db.loyaltyAccount.findMany({
      where: {
        brandId,
        type: LoyaltyAccountType.BONUS,
        levelId: { not: null },
      },
      select: LEVEL_SELECT,
    });
    return rows.map(levelOf);
  }

  /**
   * Accounts on levels about to be deleted drop to the first level with no dates, in the
   * transaction of the program save. Returns them as they were.
   */
  async clearLevels(levelIds: readonly string[]): Promise<BonusAccountLevel[]> {
    requireTransaction();
    if (!levelIds.length) return [];
    const rows = await this.db.loyaltyAccount.findMany({
      where: { type: LoyaltyAccountType.BONUS, levelId: { in: [...levelIds] } },
      select: LEVEL_SELECT,
      orderBy: { id: 'asc' },
    });
    if (rows.length)
      await this.db.loyaltyAccount.updateMany({
        where: { id: { in: rows.map((row) => row.id) } },
        data: {
          levelId: null,
          levelReachedOn: null,
          levelReviewOn: null,
          levelNoticeFor: null,
        },
      });
    return rows.map(levelOf);
  }

  /** Sets the level of a client (creating the account); returns the level before. */
  async setLevel(input: SetBonusLevelInput): Promise<BonusAccountLevel> {
    requireTransaction();
    const { id } = await this.ensure(
      input.brandId,
      input.clientId,
      input.currency,
    );
    const before = await this.db.loyaltyAccount.findUniqueOrThrow({
      where: { id },
      select: LEVEL_SELECT,
    });
    await this.db.loyaltyAccount.update({
      where: { id },
      data: {
        levelId: input.levelId,
        levelReachedOn: input.reachedOn && TimeUtils.dateOnly(input.reachedOn),
        levelReviewOn: input.reviewOn && TimeUtils.dateOnly(input.reviewOn),
        levelNoticeFor: null,
      },
    });
    return levelOf(before);
  }
}

function levelOf(row: {
  id: string;
  clientId: string | null;
  levelId: string | null;
  levelReachedOn: Date | null;
  levelReviewOn: Date | null;
}): BonusAccountLevel {
  return {
    accountId: row.id,
    clientId: row.clientId!,
    levelId: row.levelId,
    levelReachedOn: row.levelReachedOn,
    levelReviewOn: row.levelReviewOn,
  };
}
