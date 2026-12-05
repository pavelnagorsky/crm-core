import { Prisma } from '@prisma/client';
import { booking } from '../testing/factories/booking.factory.js';
import { itemsInterval, withItemWrites } from './booking-draft.rules.js';

describe('withItemWrites', () => {
  const visit = booking();
  const [item] = visit.items;

  it('applies price layers, custom prices and abonements of the edit to the items', () => {
    const [priced] = withItemWrites(visit.items, {
      items: {
        update: [
          {
            where: { id: item.id },
            data: {
              listPrice: new Prisma.Decimal('60.00'),
              chargedPrice: new Prisma.Decimal('54.00'),
              discountTotal: new Prisma.Decimal('6.00'),
              customPrice: '45.00',
              abonementAccountId: 'account-1',
              abonementCounterId: { set: 'counter-1' },
              abonementVisitPrice: new Prisma.Decimal('30.00'),
              priceAdjustments: { deleteMany: {}, create: [] },
            },
          },
        ],
      },
    });

    expect(priced.listPrice.toFixed(2)).toBe('60.00');
    expect(priced.chargedPrice.toFixed(2)).toBe('54.00');
    expect(priced.discountTotal.toFixed(2)).toBe('6.00');
    expect(priced.customPrice?.toFixed(2)).toBe('45.00');
    expect(priced.abonementAccountId).toBe('account-1');
    expect(priced.abonementCounterId).toBe('counter-1');
    expect(priced.abonementVisitPrice?.toFixed(2)).toBe('30.00');
    expect(priced.staffId).toBe(item.staffId);
  });

  it('clears a custom price written as null and keeps items the edit does not touch', () => {
    const custom = { ...item, customPrice: new Prisma.Decimal('40.00') };
    const other = { ...item, id: 'other', customPrice: new Prisma.Decimal('35.00') };

    const [cleared, kept] = withItemWrites([custom, other], {
      items: { update: { where: { id: item.id }, data: { customPrice: null } } },
    });

    expect(cleared.customPrice).toBeNull();
    expect(kept).toBe(other);
  });

  it('changes nothing without item writes', () => {
    expect(withItemWrites(visit.items, {})).toEqual(visit.items);
  });

  it('spans the items', () => {
    const later = {
      ...item,
      startAt: new Date('2026-09-24T11:00:00Z'),
      endAt: new Date('2026-09-24T12:30:00Z'),
    };
    expect(itemsInterval([later, item])).toEqual({
      startAt: item.startAt,
      endAt: later.endAt,
    });
  });
});
