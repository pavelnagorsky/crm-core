import {
  BookingItemPriceAdjustment,
  PriceAdjustmentKind,
  Prisma,
} from '@prisma/client';
import { BookingChange } from '../enums/booking-change.enum.js';
import { booking } from '../testing/factories/booking.factory.js';
import { bookingChanges } from './booking-changes.rules.js';

function layer(
  overrides: Partial<BookingItemPriceAdjustment> = {},
): BookingItemPriceAdjustment {
  return {
    id: 'layer-1',
    bookingItemId: 'booking-1-item-1',
    sortOrder: 0,
    kind: PriceAdjustmentKind.PROMOTION,
    ruleId: 'rule-1',
    title: 'Скидка',
    publicTitle: null,
    valueType: null,
    value: null,
    amount: new Prisma.Decimal('-5.00'),
    ...overrides,
  };
}

function withLayers(layers: BookingItemPriceAdjustment[]) {
  const value = booking();
  return {
    ...value,
    items: value.items.map((item) => ({ ...item, priceAdjustments: layers })),
  };
}

describe('bookingChanges', () => {
  it('sees no change between equal reads, decimals and dates compared by value', () => {
    const old = booking();
    const again = booking({
      startAt: new Date(old.startAt.getTime()),
      item: { chargedPrice: new Prisma.Decimal('50.0') },
    });
    expect(bookingChanges(old, again)).toEqual([]);
  });

  it('sees the same discounts written again as no change, another rule as a discount change', () => {
    const old = withLayers([layer()]);
    expect(bookingChanges(old, withLayers([layer({ id: 'layer-2' })]))).toEqual(
      [],
    );
    expect(
      bookingChanges(old, withLayers([layer({ ruleId: 'rule-2' })])),
    ).toEqual([BookingChange.DISCOUNT]);
  });

  it('lists every kind once, in a stable order', () => {
    const changed = bookingChanges(
      booking(),
      booking({
        notes: 'Новое',
        clientId: 'client-2',
        item: { staffId: 'boris', customPrice: new Prisma.Decimal('40.00') },
      }),
    );
    expect(changed).toEqual([
      BookingChange.STAFF,
      BookingChange.PRICE,
      BookingChange.CLIENT,
      BookingChange.NOTES,
    ]);
  });

  it('sees a new line length as a duration change even at the same price', () => {
    const old = booking();
    const longer = booking({ item: { serviceDuration: 90 } });
    expect(bookingChanges(old, longer)).toEqual([BookingChange.DURATION]);
  });

  it('sees new guests as a change even within the included ones and at the same price', () => {
    const old = booking();
    const more = booking({ item: { people: 3 } });
    expect(bookingChanges(old, more)).toEqual([BookingChange.PEOPLE]);
  });
});
