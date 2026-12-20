import { Prisma } from '@prisma/client';
import { BookingChange } from '../enums/booking-change.enum.js';
import { BookingItemWithAdjustments } from '../interfaces/booking-item-with-adjustments.interface.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';

type Item = BookingItemWithAdjustments;
type Value = string | number | boolean | Date | Prisma.Decimal | null;

const PRICE_FIELDS = [
  'basePrice',
  'staffPrice',
  'listPrice',
  'discountTotal',
  'chargedPrice',
  'customPrice',
  'abonementVisitPrice',
] as const satisfies readonly (keyof Item)[];

function same(a: Value, b: Value): boolean {
  if (a === null || b === null) return a === b;
  if (a instanceof Date && b instanceof Date)
    return a.getTime() === b.getTime();
  if (a instanceof Prisma.Decimal && b instanceof Prisma.Decimal)
    return a.equals(b);
  return a === b;
}

function anyDiffers<T>(a: T, b: T, keys: readonly (keyof T)[]): boolean {
  return keys.some((key) => !same(a[key] as Value, b[key] as Value));
}

/** The discounts on an item as a comparable string. */
function adjustmentsKey(layers: NonNullable<Item['priceAdjustments']>): string {
  return layers
    .map(
      (layer) =>
        `${layer.kind}:${layer.ruleId ?? ''}:${layer.amount.toFixed(2)}`,
    )
    .join('|');
}

/**
 * Every kind of change between the booking before and after a write, in the order of
 * `BookingChange`. Empty when the write changed nothing a subscriber could depend on.
 */
export function bookingChanges(
  old: BookingWithItems,
  updated: BookingWithItems,
): BookingChange[] {
  const changes = new Set<BookingChange>();
  if (anyDiffers(old, updated, ['startAt', 'endAt', 'isCustomTime']))
    changes.add(BookingChange.TIME);
  if (anyDiffers(old, updated, ['clientId'])) changes.add(BookingChange.CLIENT);
  if (
    anyDiffers(old, updated, [
      'clientFirstName',
      'clientLastName',
      'clientPhone',
      'clientEmail',
    ])
  )
    changes.add(BookingChange.CONTACT);
  if (anyDiffers(old, updated, ['notes', 'internalNotes']))
    changes.add(BookingChange.NOTES);
  if (anyDiffers(old, updated, ['trafficSource', 'trafficSourceDetail']))
    changes.add(BookingChange.SOURCE);
  if (anyDiffers(old, updated, ['promoCode']))
    changes.add(BookingChange.PROMO_CODE);
  if (anyDiffers(old, updated, ['certificateCode']))
    changes.add(BookingChange.CERTIFICATE);
  if (anyDiffers(old, updated, ['groupSessionId']))
    changes.add(BookingChange.GROUP_SESSION);

  const oldItems: Item[] = old.items;
  const nextById = new Map<string, Item>(
    updated.items.map((item) => [item.id, item]),
  );
  if (
    oldItems.length !== updated.items.length ||
    oldItems.some((item) => nextById.get(item.id)?.serviceId !== item.serviceId)
  )
    changes.add(BookingChange.SERVICES);
  for (const item of oldItems) {
    const next = nextById.get(item.id);
    if (!next) continue;
    if (anyDiffers(item, next, ['startAt', 'endAt']))
      changes.add(BookingChange.TIME);
    if (anyDiffers(item, next, ['serviceDuration']))
      changes.add(BookingChange.DURATION);
    if (anyDiffers(item, next, ['people'])) changes.add(BookingChange.PEOPLE);
    if (anyDiffers(item, next, ['staffId', 'staffName']))
      changes.add(BookingChange.STAFF);
    if (anyDiffers(item, next, PRICE_FIELDS)) changes.add(BookingChange.PRICE);
    if (
      anyDiffers(item, next, ['discountChoice', 'discountChoiceRuleId']) ||
      // Compared only when both reads carry the layers.
      (item.priceAdjustments !== undefined &&
        next.priceAdjustments !== undefined &&
        adjustmentsKey(item.priceAdjustments) !==
          adjustmentsKey(next.priceAdjustments))
    )
      changes.add(BookingChange.DISCOUNT);
    if (
      anyDiffers(item, next, [
        'abonementChoice',
        'abonementAccountId',
        'abonementCounterId',
      ])
    )
      changes.add(BookingChange.ABONEMENT);
  }
  return Object.values(BookingChange).filter((change) => changes.has(change));
}
