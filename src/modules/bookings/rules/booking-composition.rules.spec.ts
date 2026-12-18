import { BookingItem, BookingStatus } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { booking } from '../testing/factories/booking.factory.js';
import { bookingItemPrices } from '../testing/factories/booking-item-prices.factory.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import {
  addedItemStaffId,
  ComposedAddition,
  composeBookingItems,
  isNewItem,
} from './booking-composition.rules.js';

const START = new Date('2026-09-24T10:00:00Z');
const at = (minutes: number) => new Date(START.getTime() + minutes * 60_000);

function item(
  id: string,
  from: number,
  to: number,
  overrides: Partial<BookingItem> = {},
): BookingItem {
  return {
    id,
    bookingId: 'b',
    locationId: 'biz',
    serviceId: id,
    staffId: 'anna',
    staffKind: 'PERSON',
    sortOrder: from,
    stage: 0,
    clientShare: true,
    startAt: at(from),
    endAt: at(to),
    serviceTitle: id,
    serviceDuration: to - from,
    ...bookingItemPrices('50.00'),
    customPrice: null,
    staffName: 'Anna',
    discountChoice: null,
    discountChoiceRuleId: null,
    abonementChoice: null,
    abonementAccountId: null,
    abonementCounterId: null,
    abonementVisitPrice: null,
    outsideBundle: false,
    ...overrides,
  };
}

function visit(
  items: BookingItem[],
  overrides: Partial<BookingWithItems> = {},
  stages: readonly number[] = items.map((_, index) => index),
): BookingWithItems {
  return booking({
    id: 'b',
    startAt: START,
    items: items.map((entry, index) => ({ ...entry, stage: stages[index] })),
    ...overrides,
  });
}

const wash: ComposedAddition = {
  staffKind: 'PERSON',
  service: {
    id: 'wash',
    title: 'Мытьё',
    durationMinutes: 20,
    bufferMinutes: 10,
  },
  staffId: 'anna',
  staffName: 'Anna',
};

const code = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return (error as { errorCode: string }).errorCode;
  }
  return null;
};

describe('booking composition (R13)', () => {
  it('adds after the last service of a sequential visit', () => {
    const result = composeBookingItems(
      visit([item('cut', 0, 60), item('color', 60, 120)]),
      [],
      [wash],
    );
    const added = result.items.find(isNewItem)!;
    expect(added).toMatchObject({
      startAt: at(120),
      endAt: at(150),
      sortOrder: 61,
    });
    expect([...result.pricedIds]).toEqual([added.id]);
  });

  it('adds a parallel visit service as a new stage after the last one', () => {
    const result = composeBookingItems(
      visit([item('cut', 0, 60), item('color', 0, 90)], {}, [0, 0]),
      [],
      [wash],
    );
    expect(result.items.find(isNewItem)).toMatchObject({
      stage: 1,
      startAt: at(90),
      endAt: at(120),
    });
  });

  it('closes up a sequential visit after a removal', () => {
    const result = composeBookingItems(
      visit([
        item('cut', 0, 60),
        item('color', 60, 120),
        item('dry', 120, 150),
      ]),
      ['color'],
      [],
    );
    expect(
      result.items.map((kept) => [kept.id, kept.startAt, kept.endAt]),
    ).toEqual([
      ['cut', at(0), at(60)],
      ['dry', at(60), at(90)],
    ]);
    expect(result.removedIds).toEqual(['color']);
  });

  it('closes up the stages when a removal empties one', () => {
    const result = composeBookingItems(
      visit(
        [
          item('cut', 0, 60),
          item('color', 0, 90),
          item('dry', 90, 120),
          item('wash', 120, 150),
        ],
        {},
        [0, 0, 1, 2],
      ),
      ['dry'],
      [],
    );
    expect(
      result.items.map((kept) => [
        kept.id,
        kept.stage,
        kept.startAt,
        kept.endAt,
      ]),
    ).toEqual([
      ['cut', 0, at(0), at(60)],
      ['color', 0, at(0), at(90)],
      ['wash', 1, at(90), at(120)],
    ]);
  });

  it('replaces every service in one edit', () => {
    const result = composeBookingItems(
      visit([item('cut', 0, 60)]),
      ['cut'],
      [wash],
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      serviceId: 'wash',
      startAt: at(0),
    });
  });

  it('keeps at least one service', () => {
    expect(
      code(() => composeBookingItems(visit([item('cut', 0, 60)]), ['cut'], [])),
    ).toBe(ErrorCode.BOOKING_ITEMS_REQUIRED.code);
  });

  it.each([BookingStatus.CANCELLED, BookingStatus.NO_SHOW])(
    'refuses a %s visit',
    (status) => {
      expect(
        code(() =>
          composeBookingItems(
            visit([item('cut', 0, 60)], { status }),
            [],
            [wash],
          ),
        ),
      ).toBe(ErrorCode.BOOKING_COMPOSITION_LOCKED.code);
    },
  );

  it('refuses an unknown item', () => {
    expect(
      code(() =>
        composeBookingItems(visit([item('cut', 0, 60)]), ['x'], [wash]),
      ),
    ).toBe(ErrorCode.BOOKING_ITEM_NOT_FOUND.code);
  });

  it('refuses a completed service written off an abonement', () => {
    const old = visit(
      [
        item('cut', 0, 60, {
          abonementCounterId: 'counter',
          abonementAccountId: 'acc',
        }),
        item('dry', 60, 90),
      ],
      { status: BookingStatus.COMPLETED },
    );
    expect(code(() => composeBookingItems(old, ['cut'], []))).toBe(
      ErrorCode.BOOKING_ITEM_ON_ABONEMENT.code,
    );
  });

  describe('a bundle visit', () => {
    const bundle = (extra: BookingItem[] = []) =>
      visit([item('cut', 0, 60), item('color', 60, 120), ...extra], {
        bundleId: 'bundle',
      });

    it('keeps the bundle and adds a separate service', () => {
      const result = composeBookingItems(bundle(), [], [wash]);
      expect(result).toMatchObject({ bundleId: 'bundle', dissolved: false });
      expect(result.items.find(isNewItem)?.outsideBundle).toBe(true);
      expect(result.pricedIds.size).toBe(1);
    });

    it('breaks the bundle when one of its services goes', () => {
      const result = composeBookingItems(
        bundle([item('wash', 120, 150, { outsideBundle: true })]),
        ['color'],
        [],
      );
      expect(result).toMatchObject({
        bundleId: null,
        dissolved: true,
        unbundledIds: ['wash'],
      });
      expect([...result.pricedIds]).toEqual(['cut']);
      expect(result.items.every((kept) => !kept.outsideBundle)).toBe(true);
    });

    it('removes the whole bundle', () => {
      const result = composeBookingItems(
        bundle([item('wash', 120, 150, { outsideBundle: true })]),
        ['cut', 'color'],
        [],
      );
      expect(result).toMatchObject({ bundleId: null, unbundledIds: ['wash'] });
      expect(result.pricedIds.size).toBe(0);
    });

    it('removing an added service keeps the bundle', () => {
      const result = composeBookingItems(
        bundle([item('wash', 120, 150, { outsideBundle: true })]),
        ['wash'],
        [],
      );
      expect(result).toMatchObject({ bundleId: 'bundle', dissolved: false });
    });
  });

  it('an added service goes to the master of the visit unless named', () => {
    const old = visit([
      item('cut', 0, 60),
      item('color', 60, 120, { staffId: 'boris' }),
    ]);
    expect(addedItemStaffId(old, [], undefined)).toBe('boris');
    expect(addedItemStaffId(old, ['color'], undefined)).toBe('anna');
    expect(addedItemStaffId(old, ['cut', 'color'], undefined)).toBe('boris');
    expect(addedItemStaffId(old, [], 'vera')).toBe('vera');
  });
});

describe('the contact keeps a line of a service while guests have one (BOOKING_CLIENT_SHARE_REQUIRED)', () => {
  const company = () =>
    visit(
      [
        item('cut', 0, 60),
        item('cut-guest', 0, 60, {
          serviceId: 'cut',
          clientShare: false,
          staffId: 'boris',
        }),
      ],
      {},
      [0, 0],
    );

  it('refuses to remove the contact line while the guest line stays', () => {
    expect(code(() => composeBookingItems(company(), ['cut'], [wash]))).toBe(
      ErrorCode.BOOKING_CLIENT_SHARE_REQUIRED.code,
    );
  });

  it('removes the guest line', () => {
    const result = composeBookingItems(company(), ['cut-guest'], []);
    expect(result.items.map((kept) => kept.id)).toEqual(['cut']);
  });

  it('removes both lines of the service', () => {
    const result = composeBookingItems(
      visit(
        [
          item('cut', 0, 60),
          item('cut-guest', 0, 60, { serviceId: 'cut', clientShare: false }),
          item('color', 60, 120),
        ],
        {},
        [0, 0, 1],
      ),
      ['cut', 'cut-guest'],
      [],
    );
    expect(result.items.map((kept) => kept.id)).toEqual(['color']);
  });
});
