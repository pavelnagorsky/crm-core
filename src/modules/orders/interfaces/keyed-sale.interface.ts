import { Prisma } from '@prisma/client';
import { InventorySaleOptions } from '../../inventory/interfaces/inventory-sale-options.interface.js';
import { PaymentRequest } from '../../payments/interfaces/payment-request.interface.js';

/** A sale created confirmed, as checked before its transaction. */
export interface KeyedSale {
  idempotencyKey: string;
  requestHash: string;
  expectedTotal: Prisma.Decimal;
  /** Recorded with the sale; null without a payment. */
  paymentRequest: PaymentRequest | null;
  now: Date;
  stock: InventorySaleOptions;
}
