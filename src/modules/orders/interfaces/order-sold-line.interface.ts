import { OrderItemStatus, OrderItemType, Prisma } from '@prisma/client';

/**
 * A line of an order that a seller earns from: a product, a certificate or an abonement, as it is
 * now. Read by the payroll sync; the services of a visit order are lines of the visit instead.
 */
export interface OrderSoldLine {
  orderItemId: string;
  type: OrderItemType;
  status: OrderItemStatus;
  sellerStaffId: string | null;
  title: string;
  quantity: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
  /** quantity x listUnitPrice at currency scale: the LIST commission base. */
  listLineTotal: Prisma.Decimal;
  /** What posted returns took back. */
  returnedQuantity: Prisma.Decimal;
  returnedLineTotal: Prisma.Decimal;
  /** When the line was sold: confirmed, or the date of the sale. */
  occurredAt: Date;
}
