import { OrderStatus } from '@prisma/client';
import { OrderSoldLine } from './order-sold-line.interface.js';

/** An order with the lines its sellers earn from (`OrderSoldLine`). */
export interface OrderSoldLines {
  orderId: string;
  locationId: string;
  bookingId: string | null;
  status: OrderStatus;
  lines: OrderSoldLine[];
}
