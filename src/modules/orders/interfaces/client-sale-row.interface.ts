import { OrderStatus, Prisma } from '@prisma/client';
import { PaymentSummary } from '../../payments/interfaces/payment-summary.interface.js';
import { ClientSaleItem } from './client-sale-item.interface.js';

/** A sale of a client: an order that is not a completed visit. */
export interface ClientSaleRow {
  id: string;
  locationId: string;
  currency: string;
  occurredAt: Date;
  status: OrderStatus;
  items: ClientSaleItem[];
  sellers: string[];
  payment: PaymentSummary;
  /** Confirmed product lines minus posted returns; 0 for a voided sale. */
  amount: Prisma.Decimal;
  returned: Prisma.Decimal;
}
