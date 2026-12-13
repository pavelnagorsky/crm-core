import { Prisma } from '@prisma/client';
import { ReturnBonusRemoval } from '../../loyalty-bonuses/returns/interfaces/return-bonus-removal.interface.js';
import { RefundSplitPreview } from '../../payments/interfaces/refund-split-preview.interface.js';

/** What a product return would give back (POST orders/:orderId/returns/preview). */
export interface OrderReturnPreview {
  items: {
    orderItemId: string;
    quantity: Prisma.Decimal;
    lineSubtotal: Prisma.Decimal;
    discountTotal: Prisma.Decimal;
    lineTotal: Prisma.Decimal;
  }[];
  /** Σ lineTotal of the return. */
  totalAmount: Prisma.Decimal;
  /** Money the return gives back: the return total (every sale is paid). */
  refundAmount: Prisma.Decimal;
  /** How `refundAmount` would go back: marked parts and the unmarked rest; null when it is 0. */
  refundSplit: RefundSplitPreview | null;
  /** Bonuses the return takes back (docs/loyalty-stage2-api.md, section 3); null - none were earned. */
  bonus: ReturnBonusRemoval | null;
}
