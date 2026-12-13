import { Injectable } from '@nestjs/common';
import { LoyaltyEntryKind, Prisma } from '@prisma/client';
import { BonusAccountState } from './interfaces/bonus-account-state.interface.js';
import { BonusLinesResult } from './interfaces/bonus-lines-result.interface.js';
import { PurchaseBonusTotal } from './interfaces/purchase-bonus-total.interface.js';
import { WriteBonusLinesInput } from './interfaces/write-bonus-lines-input.interface.js';
import { BonusLedgerService } from './services/bonus-ledger.service.js';

type Tx = Prisma.TransactionClient;

/**
 * Bonus lines of purchases (docs/loyalty-stage2-api.md, sections 3 and 7) for the purchase sync of
 * loyalty-bonuses: account locks, signed EARN, WELCOME and REFERRAL lines, their totals, the
 * activity day. Account levels stay on `LoyaltyFacade`.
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

  /** Net of what the lines of this kind asked for on the account. */
  intendedBonusNet(tx: Tx, accountId: string, kind: LoyaltyEntryKind): Promise<number> {
    return this.ledger.intendedNet(tx, accountId, kind);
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
}
