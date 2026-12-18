import { BookingItem, BookingStatus, DurationMode, Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { booking } from '../testing/factories/booking.factory.js';
import { bookingItemPrices } from '../testing/factories/booking-item-prices.factory.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import {
  addedItemStaffId,
  composeBookingItems,
  isNewItem,
} from './booking-composition.rules.js';
import { ComposedAddition } from '../interfaces/composed-addition.interface.js';
import { CompositionLayout } from '../interfaces/composition-layout.interface.js';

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
    people: 1,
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
    items: items.map((entry, index) => ({
      ...entry,
      stage: stages[index],
      service: { durationMode: DurationMode.FIXED },
    })),
    ...overrides,
  });
}

const wash: ComposedAddition = {
  staffKind: 'PERSON',
  service: {
    id: 'wash',
    title: 'Мытьё',
    durationMode: 'FIXED',
    durationMinutes: 20,
    bufferMinutes: 10,
  },
  staffId: 'anna',
  staffName: 'Anna',
  people: 1,
  stage: null,
};

/** Saved lines keep their stored lengths (as custom time lines); no line gets a new length. */
const STORED: CompositionLayout = {
  timings: new Map(),
  durations: new Map(),
  people: new Map(),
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
      STORED,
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
      STORED,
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
      STORED,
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
      STORED,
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
      STORED,
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      serviceId: 'wash',
      startAt: at(0),
    });
  });

  it('keeps at least one service', () => {
    expect(
      code(() =>
        composeBookingItems(visit([item('cut', 0, 60)]), ['cut'], [], STORED),
      ),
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
            STORED,
          ),
        ),
      ).toBe(ErrorCode.BOOKING_COMPOSITION_LOCKED.code);
    },
  );

  it('refuses an unknown item', () => {
    expect(
      code(() =>
        composeBookingItems(visit([item('cut', 0, 60)]), ['x'], [wash], STORED),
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
    expect(code(() => composeBookingItems(old, ['cut'], [], STORED))).toBe(
      ErrorCode.BOOKING_ITEM_ON_ABONEMENT.code,
    );
  });

  describe('a bundle visit', () => {
    const bundle = (extra: BookingItem[] = []) =>
      visit([item('cut', 0, 60), item('color', 60, 120), ...extra], {
        bundleId: 'bundle',
      });

    it('keeps the bundle and adds a separate service', () => {
      const result = composeBookingItems(bundle(), [], [wash], STORED);
      expect(result).toMatchObject({ bundleId: 'bundle', dissolved: false });
      expect(result.items.find(isNewItem)?.outsideBundle).toBe(true);
      expect(result.pricedIds.size).toBe(1);
    });

    it('breaks the bundle when one of its services goes', () => {
      const result = composeBookingItems(
        bundle([item('wash', 120, 150, { outsideBundle: true })]),
        ['color'],
        [],
        STORED,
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
        STORED,
      );
      expect(result).toMatchObject({ bundleId: null, unbundledIds: ['wash'] });
      expect(result.pricedIds.size).toBe(0);
    });

    it('removing an added service keeps the bundle', () => {
      const result = composeBookingItems(
        bundle([item('wash', 120, 150, { outsideBundle: true })]),
        ['wash'],
        [],
        STORED,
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
    expect(
      code(() => composeBookingItems(company(), ['cut'], [wash], STORED)),
    ).toBe(ErrorCode.BOOKING_CLIENT_SHARE_REQUIRED.code);
  });

  it('removes the guest line', () => {
    const result = composeBookingItems(company(), ['cut-guest'], [], STORED);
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
      STORED,
    );
    expect(result.items.map((kept) => kept.id)).toEqual(['color']);
  });
});

describe('a new line length (docs/resources-rental-tech.md, 5.1)', () => {
  const timing = (minutes: number, buffer = 10) => ({
    serviceMinutes: minutes,
    bufferMinutes: buffer,
  });
  const game = () =>
    visit([
      item('pool', 0, 130, { serviceDuration: 120, customPrice: null }),
      item('bar', 130, 160, { serviceDuration: 20 }),
    ]);

  it('moves the lines after it by the difference and prices it again', () => {
    const old = game();
    old.items[0].customPrice = new Prisma.Decimal('30.00');
    const result = composeBookingItems(old, [], [], {
      timings: new Map([
        ['pool', timing(120)],
        ['bar', timing(20)],
      ]),
      durations: new Map([['pool', 140]]),
      people: new Map(),
    });
    const [pool, bar] = result.items;
    expect(pool).toMatchObject({
      serviceDuration: 140,
      customPrice: null,
      startAt: at(0),
      endAt: at(150),
    });
    expect(bar).toMatchObject({ startAt: at(150), endAt: at(180) });
    expect([...result.pricedIds]).toEqual(['pool']);
    expect(result.timings.get('pool')).toEqual(timing(140));
  });

  it('gives a cut buffer back when the lines are laid again', () => {
    // The bar line was stored at the close with its buffer cut to 5 minutes.
    const old = visit([
      item('pool', 0, 130, { serviceDuration: 120 }),
      item('bar', 130, 155, { serviceDuration: 20 }),
    ]);
    const result = composeBookingItems(old, [], [], {
      timings: new Map([
        ['pool', timing(120)],
        ['bar', timing(20)],
      ]),
      durations: new Map([['pool', 60]]),
      people: new Map(),
    });
    expect(result.items[1]).toMatchObject({ startAt: at(70), endAt: at(100) });
  });

  it('sets the length of a custom time line without a buffer', () => {
    const result = composeBookingItems(
      visit([item('pool', 0, 90), item('bar', 90, 120)], {
        isCustomTime: true,
      }),
      [],
      [],
      {
        timings: new Map(),
        durations: new Map([['pool', 120]]),
        people: new Map(),
      },
    );
    expect(result.items[0]).toMatchObject({ endAt: at(120) });
    expect(result.items[1]).toMatchObject({ startAt: at(120), endAt: at(150) });
    expect(result.timings.get('pool')).toBeNull();
  });

  it('lengthens a COMPLETED visit, as adding a service does', () => {
    const result = composeBookingItems(
      visit([item('pool', 0, 130, { serviceDuration: 120 })], {
        status: BookingStatus.COMPLETED,
      }),
      [],
      [],
      {
        timings: new Map([['pool', timing(120)]]),
        durations: new Map([['pool', 150]]),
      people: new Map(),
      },
    );
    expect(result.items[0]).toMatchObject({ endAt: at(160) });
  });
});

describe('guests and places of a resource (docs/resources-rental-tech.md, 6)', () => {
  const sauna = () =>
    visit([
      item('sauna', 0, 120, {
        staffKind: 'RESOURCE',
        serviceDuration: 120,
        people: 4,
        customPrice: new Prisma.Decimal('90.00'),
      }),
    ]);

  it('new guests price the line again without its custom price and keep its time', () => {
    const result = composeBookingItems(sauna(), [], [], {
      ...STORED,
      people: new Map([['sauna', 6]]),
    });
    expect(result.items[0]).toMatchObject({
      people: 6,
      customPrice: null,
      startAt: at(0),
      endAt: at(120),
    });
    expect([...result.pricedIds]).toEqual(['sauna']);
  });

  it('changes guests of a COMPLETED visit', () => {
    const old = sauna();
    old.status = BookingStatus.COMPLETED;
    const result = composeBookingItems(old, [], [], {
      ...STORED,
      people: new Map([['sauna', 5]]),
    });
    expect(result.items[0].people).toBe(5);
  });

  const table: ComposedAddition = {
    ...wash,
    staffKind: 'RESOURCE',
    service: { ...wash.service, id: 'pool', title: 'Пул', bufferMinutes: 0 },
    staffId: 'table-2',
    staffName: 'Стол 2',
  };

  it('one more table joins a saved stage: it starts with it and is the contact\'s', () => {
    const old = visit([
      item('pool', 0, 120, { staffKind: 'RESOURCE', staffId: 'table-1' }),
      item('bar', 120, 150),
    ]);
    const result = composeBookingItems(
      old,
      [],
      [{ ...table, service: { ...table.service, durationMinutes: 120 }, stage: 0 }],
      STORED,
    );
    const added = result.items.find(isNewItem)!;
    expect(added).toMatchObject({
      serviceId: 'pool',
      stage: 0,
      clientShare: true,
      startAt: at(0),
      endAt: at(120),
    });
    expect(result.items.find((entry) => entry.id === 'bar')).toMatchObject({
      startAt: at(120),
    });
  });

  it('a longer line in a saved stage moves the stages after it', () => {
    const old = visit([
      item('pool', 0, 60, { staffKind: 'RESOURCE' }),
      item('bar', 60, 90),
    ]);
    const result = composeBookingItems(
      old,
      [],
      [{ ...table, service: { ...table.service, durationMinutes: 90 }, stage: 0 }],
      STORED,
    );
    expect(result.items.find((entry) => entry.id === 'bar')).toMatchObject({
      startAt: at(90),
      endAt: at(120),
    });
  });

  it('another line of a person\'s service in the stage is a guest', () => {
    const old = visit([item('wash', 0, 30)]);
    const result = composeBookingItems(old, [], [{ ...wash, stage: 0 }], STORED);
    expect(result.items.find(isNewItem)?.clientShare).toBe(false);
  });

  it('a stage without lines is 400 BOOKING_STAGES_INVALID', () => {
    expect(
      code(() =>
        composeBookingItems(sauna(), [], [{ ...table, stage: 3 }], STORED),
      ),
    ).toBe(ErrorCode.BOOKING_STAGES_INVALID.code);
  });
});
