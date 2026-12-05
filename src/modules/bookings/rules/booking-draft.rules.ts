import { Prisma } from '@prisma/client';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';

type DraftItem = BookingWithItems['items'][number];

/**
 * The items with the item writes of an edit (`BookingRepricingService.bookingWrite`) applied in
 * memory: price layers, custom prices and abonements, so a preview sees the prices the edit
 * would store without writing them.
 */
export function withItemWrites(
  items: BookingWithItems['items'],
  write: Pick<Prisma.BookingUpdateInput, 'items'>,
): BookingWithItems['items'] {
  const raw = write.items?.update;
  const updates = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
  const dataById = new Map(
    updates.map((update) => [update.where.id, update.data] as const),
  );
  return items.map((item): DraftItem => {
    const data = dataById.get(item.id);
    if (!data) return item;
    return {
      ...item,
      basePrice: decimalOf(data.basePrice, item.basePrice) ?? item.basePrice,
      staffPrice: decimalOf(data.staffPrice, item.staffPrice) ?? item.staffPrice,
      listPrice: decimalOf(data.listPrice, item.listPrice) ?? item.listPrice,
      discountTotal:
        decimalOf(data.discountTotal, item.discountTotal) ?? item.discountTotal,
      chargedPrice:
        decimalOf(data.chargedPrice, item.chargedPrice) ?? item.chargedPrice,
      customPrice: decimalOf(data.customPrice, item.customPrice),
      abonementVisitPrice: decimalOf(
        data.abonementVisitPrice,
        item.abonementVisitPrice,
      ),
      abonementAccountId: idOf(data.abonementAccountId, item.abonementAccountId),
      abonementCounterId: idOf(data.abonementCounterId, item.abonementCounterId),
    };
  });
}

/** The earliest start and the latest end of the items. */
export function itemsInterval(items: BookingWithItems['items']): {
  startAt: Date;
  endAt: Date;
} {
  return {
    startAt: new Date(Math.min(...items.map((item) => item.startAt.getTime()))),
    endAt: new Date(Math.max(...items.map((item) => item.endAt.getTime()))),
  };
}

/** A written decimal: a value, null or `{ set }`; anything else keeps the current value. */
function decimalOf(
  value: unknown,
  current: Prisma.Decimal | null,
): Prisma.Decimal | null {
  if (value === undefined) return current;
  if (value === null) return null;
  if (Prisma.Decimal.isDecimal(value)) return value;
  if (typeof value === 'string' || typeof value === 'number')
    return new Prisma.Decimal(value);
  if (typeof value === 'object' && 'set' in value)
    return decimalOf((value as { set?: unknown }).set, current);
  return current;
}

/** A written id: a string, null or `{ set }`; anything else keeps the current value. */
function idOf(value: unknown, current: string | null): string | null {
  if (value === undefined) return current;
  if (value === null || typeof value === 'string') return value;
  if (typeof value === 'object' && 'set' in value)
    return idOf((value as { set?: unknown }).set, current);
  return current;
}
