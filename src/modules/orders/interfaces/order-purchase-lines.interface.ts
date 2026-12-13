import { OrderStatus } from '@prisma/client';
import { OrderPurchaseLine } from './order-purchase-line.interface.js';

/** An order with its confirmed lines, for the bonus purchase of a visit or a sale. */
export interface OrderPurchaseLines {
  orderId: string;
  locationId: string;
  bookingId: string | null;
  clientId: string | null;
  status: OrderStatus;
  occurredAt: Date;
  lines: OrderPurchaseLine[];
}
