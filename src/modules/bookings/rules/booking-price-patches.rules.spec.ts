import { Prisma } from '@prisma/client';
import { BookingWriteWarning } from '../enums/booking-write-warning.enum.js';
import { booking } from '../testing/factories/booking.factory.js';
import { customPriceResetWarnings } from './booking-price-patches.rules.js';

describe('customPriceResetWarnings', () => {
  const old = booking({
    item: { customPrice: new Prisma.Decimal('30.00'), serviceDuration: 60 },
  });
  const id = old.items[0].id;
  const after = (serviceDuration: number, customPrice: string | null) =>
    booking({
      item: {
        serviceDuration,
        customPrice:
          customPrice === null ? null : new Prisma.Decimal(customPrice),
      },
    });

  it('warns when a new length drops the custom price, by a patch or a custom end', () => {
    expect(
      customPriceResetWarnings(old, after(90, null), {
        items: [{ id, durationMinutes: 90 }],
      }),
    ).toEqual([BookingWriteWarning.CUSTOM_PRICE_RESET]);
    expect(customPriceResetWarnings(old, after(90, null), {})).toEqual([
      BookingWriteWarning.CUSTOM_PRICE_RESET,
    ]);
  });

  it('stays quiet when the patch sets the price, the price is cleared on purpose or the length is the same', () => {
    expect(
      customPriceResetWarnings(old, after(90, '35.00'), {
        items: [{ id, durationMinutes: 90, customPrice: '35.00' }],
      }),
    ).toEqual([]);
    expect(
      customPriceResetWarnings(old, after(90, null), {
        items: [{ id, durationMinutes: 90, customPrice: null }],
      }),
    ).toEqual([]);
    expect(customPriceResetWarnings(old, after(60, null), {})).toEqual([]);
  });

  it('warns when new guests drop the custom price', () => {
    expect(
      customPriceResetWarnings(
        old,
        booking({ item: { serviceDuration: 60, people: 6, customPrice: null } }),
        { items: [{ id, people: 6 }] },
      ),
    ).toEqual([BookingWriteWarning.CUSTOM_PRICE_RESET]);
  });
});
