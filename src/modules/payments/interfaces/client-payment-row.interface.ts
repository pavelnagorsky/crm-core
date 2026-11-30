import { Prisma } from '@prisma/client';
import { PaymentMethod } from '../enums/payment-method.enum.js';
import { PaymentType } from '../enums/payment-type.enum.js';

/** An active journal record of an order of a client. */
export interface ClientPaymentRow {
  id: string;
  locationId: string;
  currency: string;
  occurredAt: Date;
  type: PaymentType;
  method: PaymentMethod;
  /** Positive, whatever the type. */
  amount: Prisma.Decimal;
  orderId: string;
  orderOccurredAt: Date;
  bookingId: string | null;
  bookingStartAt: Date | null;
  /** Confirmed lines of the order. */
  titles: string[];
}
