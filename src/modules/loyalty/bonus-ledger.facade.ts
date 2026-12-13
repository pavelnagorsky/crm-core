import { Injectable } from '@nestjs/common';
import { LoyaltyEntryKind, Prisma } from '@prisma/client';
import { BonusAccountState } from './interfaces/bonus-account-state.interface.js';
import { BonusAccountTimeline } from './interfaces/bonus-account-timeline.interface.js';
import { BonusKeyedEntry } from './interfaces/bonus-keyed-entry.interface.js';
import { BonusNoticeAccount } from './interfaces/bonus-notice-account.interface.js';
import { BonusNoticeMarks } from './interfaces/bonus-notice-marks.interface.js';
import { BonusLinesResult } from './interfaces/bonus-lines-result.interface.js';
import { PurchaseBonusTotal } from './interfaces/purchase-bonus-total.interface.js';
import { WriteBonusLinesInput } from './interfaces/write-bonus-lines-input.interface.js';
import { BonusLedgerService } from './services/bonus-ledger.service.js';

type Tx = Prisma.TransactionClient;

/**
 * Bonus accounts and lines for loyalty-bonuses and the bonus notices (docs/loyalty-stage2-api.md,
 * sections 3, 7, 8, 9 and 12): account locks, signed lines of purchases, by hand and of the expiry,
 * their totals, the activity day, the notice marks. Account levels stay on `LoyaltyFacade`.
 */
@Injectable()
export class BonusLedgerFacade {
  constructor(private readonly ledger: BonusLedgerService) {}

  /** The bonus accounts of these clients that exist, locked FOR UPDATE in id order, by client id. */
  lockBonusAccounts(
    tx: Tx,
    brandId: string,
    clientIds: readonly string[],
  ): Promise<Map<string, BonusAccountState>> {
    return this.ledger.lockForClients(tx, brandId, clientIds);
  }

  /** Signed lines of one client; a take-off is cut to the balance. */
  writeBonusLines(tx: Tx, input: WriteBonusLinesInput): Promise<BonusLinesResult> {
    return this.ledger.writeLines(tx, input);
  }

  /** Net bonus lines of a purchase per account, kind and referred client. */
  purchaseBonusTotals(tx: Tx, purchaseId: string): Promise<PurchaseBonusTotal[]> {
    return this.ledger.purchaseTotals(tx, purchaseId);
  }

  /**
   * One reward on the account (WELCOME; REFERRAL for one referred client): the net its lines asked
   * for and what the client kept beyond it (forgiven).
   */
  bonusRewardNet(
    tx: Tx,
    accountId: string,
    kind: LoyaltyEntryKind,
    referredClientId: string | null = null,
  ): Promise<{ intended: number; forgiven: number }> {
    return this.ledger.rewardNet(tx, accountId, kind, referredClientId);
  }

  /** Referral rewards of the account granted in [from, to) that still stand. */
  referralRewardsIn(tx: Tx, accountId: string, from: Date, to: Date): Promise<number> {
    return this.ledger.referralRewardsIn(tx, accountId, from, to);
  }

  /** The bonuses each of these referred clients brought their referrer, net. */
  referralRewardAmounts(referredClientIds: readonly string[]): Promise<Map<string, number>> {
    return this.ledger.referralRewardAmounts(referredClientIds);
  }

  /** The day of the last active purchase of the client, `YYYY-MM-DD` or null. */
  setLastBonusActivity(tx: Tx, accountId: string, day: string | null): Promise<void> {
    return this.ledger.setLastActivity(tx, accountId, day);
  }

  /** The bonus account of the client with its day columns; null without one. */
  bonusTimelineOf(brandId: string, clientId: string, tx?: Tx): Promise<BonusAccountTimeline | null> {
    return this.ledger.timelineOf(brandId, clientId, tx);
  }

  /** A bonus account with its client, for a notice to the client. */
  bonusNoticeAccount(accountId: string, tx?: Tx): Promise<BonusNoticeAccount | null> {
    return this.ledger.noticeAccount(accountId, tx);
  }

  /** The client was told about this burn day or review day: the next run does not tell again. */
  markBonusNotices(tx: Tx, accountId: string, marks: BonusNoticeMarks): Promise<void> {
    return this.ledger.markNotices(tx, accountId, marks);
  }

  /** GRANT and DEDUCT lines of a request key: a repeated request finds its first result. */
  keyedBonusEntries(tx: Tx, brandId: string, idempotencyKey: string): Promise<BonusKeyedEntry[]> {
    return this.ledger.keyedEntries(tx, brandId, idempotencyKey);
  }
}
