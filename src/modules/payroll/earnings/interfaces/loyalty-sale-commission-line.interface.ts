import { Prisma } from '@prisma/client';

/** A sold certificate or abonement line with a seller (docs/loyalty-stage3-api.md, section 4). */
export interface LoyaltySaleCommissionLine {
  /** The sale location. */
  locationId: string;
  orderId: string;
  orderItemId: string;
  sellerStaffId: string;
  /** The line price: the commission base. */
  price: Prisma.Decimal;
  currency: string;
  occurredAt: Date;
  description: string;
}
