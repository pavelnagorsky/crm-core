import { Prisma } from '@prisma/client';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';

type ServiceLine =
  | OrderWithItems['items'][number]
  | Prisma.OrderItemUncheckedCreateWithoutOrderInput;

const decimal = (value: unknown): string | null =>
  value == null
    ? null
    : new Prisma.Decimal(value as Prisma.Decimal.Value).toString();

/**
 * What a confirmed service line of a visit sells, as one comparable string: a stored line is
 * current when its state equals the state the visit item gives now.
 */
export function serviceLineState(line: ServiceLine): string {
  return JSON.stringify([
    line.bookingItemId ?? null,
    line.catalogItemId ?? null,
    line.title,
    decimal(line.quantity),
    decimal(line.baseUnitPrice),
    decimal(line.listUnitPrice),
    decimal(line.customUnitPrice),
    decimal(line.unitPrice),
    decimal(line.lineSubtotal),
    decimal(line.discountTotal ?? 0),
    decimal(line.lineTotal),
    line.sellerStaffId ?? null,
    line.sellerName ?? null,
    line.occurredAt == null ? null : new Date(line.occurredAt).getTime(),
  ]);
}
