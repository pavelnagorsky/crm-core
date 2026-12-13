import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { ReturnBonusChange } from './interfaces/return-bonus-change.interface.js';
import { ReturnBonusRemoval } from './interfaces/return-bonus-removal.interface.js';
import { returnBonusRemoval } from './rules/return-bonus.rules.js';

type Tx = Prisma.TransactionClient;

/**
 * How many bonuses a product return would take back (docs/loyalty-stage2-api.md, section 3,
 * «Окно возврата»). A low part of loyalty-bonuses: it reads the purchase of the order and the
 * client's balance, never the orders, so the return preview of orders can call it without a
 * module cycle. Writes nothing.
 */
@Injectable()
export class BonusReturnPreviewFacade {
  constructor(
    private readonly db: DatabaseService,
    private readonly loyalty: LoyaltyFacade,
  ) {}

  /** Null - no purchase with accrued bonuses (no client, the program was off, a DISCOUNT level). */
  async preview(tx: Tx, change: ReturnBonusChange): Promise<ReturnBonusRemoval | null> {
    const purchase = await tx.loyaltyPurchase.findUnique({
      where: change.bookingId ? { bookingId: change.bookingId } : { orderId: change.orderId },
    });
    if (!purchase || purchase.bonusTarget <= 0) return null;
    const balance = await this.loyalty.bonusBalance(purchase.brandId, purchase.clientId, tx);
    return returnBonusRemoval(purchase, change, balance);
  }
}
