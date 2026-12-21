import { HttpStatus } from '@nestjs/common';
import { BundlePricingMode, PriceScheduleType, Prisma } from '@prisma/client';
import { ReadConsistency } from '../../shared/cache/enums/read-consistency.enum.js';
import { ErrorCode } from '../../shared/validation/error-codes.enum.js';
import { ServiceLinePrice } from './interfaces/service-line-price.interface.js';
import { ServicePriceLineRequest } from './interfaces/service-price-line-request.interface.js';
import { PricingMode } from './enums/pricing-mode.enum.js';
import { QuoteSubjectKind } from './enums/quote-subject-kind.enum.js';
import { ServicePriceRequest } from './interfaces/service-price-request.interface.js';
import { PricingFacade } from './pricing.facade.js';
import { pricingContextStub } from './testing/pricing-context.stub.js';
import { PricingSnapshotServiceOptions } from './testing/interfaces/pricing-snapshot-service-options.interface.js';
import {
  priceLevelRow,
  pricingSnapshotService,
  staffPricingProfile,
} from './testing/pricing-snapshot-service.factory.js';
import { bookingCatalogSnapshot } from './testing/booking-catalog-snapshot.factory.js';
import { rejectedAppException } from './testing/rejected-app-exception.js';
import { priceRuleRecord } from './testing/price-rule-record.factory.js';

const dec = (value: string) => new Prisma.Decimal(value);

function line(
  serviceId: string,
  customPrice: string | null = null,
): ServicePriceLineRequest {
  return {
    serviceId,
    staffId: 'anna',
    customPrice: customPrice === null ? null : dec(customPrice),
  };
}

/** Money layers of a line as fixed-scale strings. */
function layers(price: ServiceLinePrice) {
  return {
    serviceId: price.serviceId,
    basePrice: price.basePrice.toFixed(2),
    staffPrice: price.staffPrice.toFixed(2),
    listPrice: price.listPrice.toFixed(2),
    discountTotal: price.discountTotal.toFixed(2),
    chargedPrice: price.chargedPrice.toFixed(2),
    customPrice: price.customPrice?.toFixed(2) ?? null,
  };
}

function pricingFacade(
  catalog = bookingCatalogSnapshot(),
  sources: PricingSnapshotServiceOptions = {},
) {
  const { service: snapshots, ...spies } = pricingSnapshotService({
    ...sources,
    catalog,
  });
  const load = vi.spyOn(snapshots, 'load');
  return {
    facade: new PricingFacade(snapshots, pricingContextStub()),
    load,
    ...spies,
  };
}

/** Service lines over the book of a session: CACHED reads as PREVIEW, FRESH as STORE. */
async function quoteServices(
  facade: PricingFacade,
  locationId: string,
  request: ServicePriceRequest,
  consistency: ReadConsistency,
) {
  const book = await facade
    .open(locationId, modeOf(consistency))
    .book();
  return facade.quoteWithBook(book, request);
}

function modeOf(consistency: ReadConsistency): PricingMode {
  return consistency === ReadConsistency.FRESH
    ? PricingMode.STORE
    : PricingMode.PREVIEW;
}

/** Senior level: cut 80.00, color 70.00. Boris is Senior, Dmitri is Senior with a personal cut 75.00. */
const leveledSources: PricingSnapshotServiceOptions = {
  levels: [
    priceLevelRow('base', 'Базовый', true),
    priceLevelRow('senior', 'Старший', false, 1),
  ],
  levelPrices: [
    { serviceId: 'cut', priceLevelId: 'senior', price: dec('80.00') },
    { serviceId: 'color', priceLevelId: 'senior', price: dec('70.00') },
  ],
  staff: [
    staffPricingProfile('anna'),
    staffPricingProfile('boris', 'senior'),
    staffPricingProfile('dmitri', 'senior', { cut: '75.00' }),
  ],
};

function lineWith(
  serviceId: string,
  staffId: string | null,
): ServicePriceLineRequest {
  return { serviceId, staffId, customPrice: null };
}

describe('PricingFacade', () => {
  describe.each([
    [
      'separate services',
      null,
      [line('cut'), line('color')],
      [
        ['60.00', null],
        ['90.00', null],
      ],
    ],
    [
      'SUM bundle',
      'sum-bundle',
      [line('cut'), line('color')],
      [
        ['60.00', null],
        ['90.00', null],
      ],
    ],
    [
      'FIXED bundle',
      'fixed-bundle',
      [line('cut'), line('color')],
      [
        ['48.00', null],
        ['72.00', null],
      ],
    ],
    [
      'custom prices',
      null,
      [line('cut', '55.5'), line('color', '0')],
      [
        ['60.00', '55.50'],
        ['90.00', '0.00'],
      ],
    ],
  ])('%s', (_name, bundleId, lines, expected) => {
    it('returns Decimal layers converted exactly from the catalog', async () => {
      const { facade } = pricingFacade();
      const quote = await quoteServices(facade, 
        'location',
        { bundleId, lines, visit: null },
        ReadConsistency.CACHED,
      );
      expect(quote.lines.map(layers)).toEqual(
        expected.map(([price, customPrice], index) => ({
          serviceId: lines[index].serviceId,
          basePrice: price,
          staffPrice: price,
          listPrice: price,
          discountTotal: '0.00',
          chargedPrice: price,
          customPrice,
        })),
      );
      for (const price of quote.lines) {
        expect(price.basePrice).toBeInstanceOf(Prisma.Decimal);
        expect(price.adjustments).toEqual([]);
      }
    });
  });

  it('hands the span and the length of an hourly line to the engine', async () => {
    const { facade } = pricingFacade();
    const book = await facade.open('biz', PricingMode.PREVIEW).book();
    const quote = vi.spyOn(book, 'quote');
    const span = { startMs: 1_800_000_000_000, endMs: 1_800_000_000_000 + 50 * 60_000 };
    facade.quoteWithBook(book, {
      bundleId: null,
      lines: [{ ...lineWith('cut', null), span }, { ...lineWith('color', null), minutes: 90 }],
      visit: null,
    });
    expect(quote.mock.calls[0][0].lines).toEqual([
      expect.objectContaining({ serviceId: 'cut', span }),
      expect.objectContaining({ serviceId: 'color', minutes: 90 }),
    ]);
  });

  it('keeps cents through the minor-unit round trip', async () => {
    const { facade } = pricingFacade(
      bookingCatalogSnapshot({
        services: { cut: '33.33', color: '0.01' },
        bundles: [
          {
            id: 'fixed',
            pricingMode: BundlePricingMode.FIXED,
            fixedPrice: '100.01',
            serviceIds: ['cut', 'color'],
          },
        ],
      }),
    );
    const separate = await quoteServices(facade, 
      'location',
      {
        bundleId: null,
        lines: [line('cut', '12.34'), line('color')],
        visit: null,
      },
      ReadConsistency.FRESH,
    );
    expect(separate.lines.map(layers)).toMatchObject([
      { basePrice: '33.33', customPrice: '12.34' },
      { basePrice: '0.01', customPrice: null },
    ]);
    const bundle = await quoteServices(facade, 
      'location',
      { bundleId: 'fixed', lines: [line('cut'), line('color')], visit: null },
      ReadConsistency.FRESH,
    );
    const shares = bundle.lines.map((price) => price.basePrice);
    expect(shares.map((share) => share.toFixed(2))).toEqual(['99.98', '0.03']);
    expect(shares[0].plus(shares[1]).toFixed(2)).toBe('100.01');
  });

  it.each([
    [
      'unknown service',
      null,
      'missing',
      ErrorCode.BOOKING_SERVICE_NOT_FOUND.code,
      HttpStatus.NOT_FOUND,
    ],
    [
      'unknown bundle',
      'missing',
      'cut',
      ErrorCode.BOOKING_BUNDLE_NOT_FOUND.code,
      HttpStatus.NOT_FOUND,
    ],
    [
      'FIXED bundle without a price',
      'no-price',
      'cut',
      ErrorCode.BUNDLE_FIXED_PRICE_REQUIRED.code,
      HttpStatus.BAD_REQUEST,
    ],
  ])(
    'rejects %s with %s',
    async (_name, bundleId, serviceId, errorCode, status) => {
      const { facade } = pricingFacade(
        bookingCatalogSnapshot({
          bundles: [
            {
              id: 'no-price',
              pricingMode: BundlePricingMode.FIXED,
              fixedPrice: null,
              serviceIds: ['cut'],
            },
          ],
        }),
      );
      const error = await rejectedAppException(
        quoteServices(facade, 
          'location',
          { bundleId, lines: [line(serviceId)], visit: null },
          ReadConsistency.CACHED,
        ),
      );
      expect(error.errorCode).toBe(errorCode);
      expect(error.getStatus()).toBe(status);
    },
  );

  it.each([
    ['a missing item', ['cut']],
    ['an extra item', ['cut', 'color', 'wash']],
    ['a foreign service', ['cut', 'wash']],
    ['a repeated service', ['cut', 'cut']],
    ['uneven lines per person', ['cut', 'color', 'cut']],
  ])(
    'answers 409 BOOKING_BUNDLE_CHANGED for bundle lines with %s',
    async (_case, serviceIds) => {
      const { facade } = pricingFacade(
        bookingCatalogSnapshot({
          services: { cut: '60.00', color: '90.00', wash: '15.00' },
        }),
      );
      const error = await rejectedAppException(
        quoteServices(facade, 
          'location',
          {
            bundleId: 'fixed-bundle',
            lines: serviceIds.map((id) => line(id)),
            visit: null,
          },
          ReadConsistency.FRESH,
        ),
      );
      expect(error.errorCode).toBe(ErrorCode.BOOKING_BUNDLE_CHANGED.code);
      expect(error.getStatus()).toBe(HttpStatus.CONFLICT);
    },
  );

  it('accepts bundle lines once per person for a company', async () => {
    const { facade } = pricingFacade();
    const { lines } = await quoteServices(facade, 
      'location',
      {
        bundleId: 'fixed-bundle',
        lines: [line('cut'), line('color'), line('cut'), line('color')],
        visit: null,
      },
      ReadConsistency.FRESH,
    );
    expect(lines).toHaveLength(4);
  });

  it('prices bundle lines in the caller order: item order is not part of the check', async () => {
    const { facade } = pricingFacade();
    const { lines } = await quoteServices(facade, 
      'location',
      {
        bundleId: 'fixed-bundle',
        lines: [line('color'), line('cut')],
        visit: null,
      },
      ReadConsistency.FRESH,
    );
    expect(lines.map(layers)).toEqual([
      expect.objectContaining({ serviceId: 'color', basePrice: '72.00' }),
      expect.objectContaining({ serviceId: 'cut', basePrice: '48.00' }),
    ]);
  });

  it.each([ReadConsistency.CACHED, ReadConsistency.FRESH])(
    'forwards %s to the snapshot loader',
    async (consistency) => {
      const { facade, load } = pricingFacade();
      await quoteServices(facade, 
        'location',
        { bundleId: null, lines: [line('cut')], visit: null },
        consistency,
      );
      expect(load).toHaveBeenCalledExactlyOnceWith('location', consistency, undefined);
    },
  );

  it('reads through the snapshot cache when CACHED and not when FRESH', async () => {
    const { facade, listPricingProfiles } = pricingFacade();
    const quote = (consistency: ReadConsistency) =>
      quoteServices(facade, 
        'location',
        { bundleId: null, lines: [line('cut')], visit: null },
        consistency,
      );
    await quote(ReadConsistency.CACHED);
    await quote(ReadConsistency.CACHED);
    expect(listPricingProfiles).toHaveBeenCalledTimes(1);
    await quote(ReadConsistency.FRESH);
    expect(listPricingProfiles).toHaveBeenCalledTimes(2);
  });

  describe('staff prices', () => {
    const quote = (
      bundleId: string | null,
      lines: ServicePriceLineRequest[],
    ) => {
      const { facade } = pricingFacade(undefined, leveledSources);
      return quoteServices(facade, 
        'location',
        { bundleId, lines, visit: null },
        ReadConsistency.FRESH,
      );
    };

    it.each([
      ['no staff', null, 'cut', '60.00', []],
      ['unknown staff', 'nobody', 'cut', '60.00', []],
      ['default level staff', 'anna', 'cut', '60.00', []],
      [
        'level price above base',
        'boris',
        'cut',
        '80.00',
        [['LEVEL', 'Старший', '20.00']],
      ],
      [
        'level price below base',
        'boris',
        'color',
        '70.00',
        [['LEVEL', 'Старший', '-20.00']],
      ],
      [
        'personal price wins over the level',
        'dmitri',
        'cut',
        '75.00',
        [['STAFF', 'dmitri', '15.00']],
      ],
      [
        'level price when there is no personal price',
        'dmitri',
        'color',
        '70.00',
        [['LEVEL', 'Старший', '-20.00']],
      ],
    ])('%s', async (_name, staffId, serviceId, staffPrice, adjustments) => {
      const { lines } = await quote(null, [lineWith(serviceId, staffId)]);
      expect(lines[0].staffPrice.toFixed(2)).toBe(staffPrice);
      expect(lines[0].listPrice.toFixed(2)).toBe(staffPrice);
      expect(lines[0].chargedPrice.toFixed(2)).toBe(staffPrice);
      expect(lines[0].basePrice.toFixed(2)).toBe(
        serviceId === 'cut' ? '60.00' : '90.00',
      );
      expect(
        lines[0].adjustments.map(({ kind, title, amount }) => [
          kind,
          title,
          amount.toFixed(2),
        ]),
      ).toEqual(adjustments);
      expect(lines[0].adjustments.map(({ sortOrder }) => sortOrder)).toEqual(
        adjustments.map((_item, index) => index),
      );
    });

    it('a SUM bundle uses the prices of the staff member of each line', async () => {
      const { lines } = await quote('sum-bundle', [
        lineWith('cut', 'boris'),
        lineWith('color', 'dmitri'),
      ]);
      expect(lines.map((price) => price.staffPrice.toFixed(2))).toEqual([
        '80.00',
        '70.00',
      ]);
    });

    it('a FIXED bundle ignores the staff', async () => {
      const { lines } = await quote('fixed-bundle', [
        lineWith('cut', 'boris'),
        lineWith('color', 'dmitri'),
      ]);
      expect(lines.map((price) => price.staffPrice.toFixed(2))).toEqual([
        '48.00',
        '72.00',
      ]);
      expect(lines.flatMap((price) => price.adjustments)).toEqual([]);
    });

    it('a custom price keeps the staff layer as history', async () => {
      const { lines } = await quote(null, [
        { serviceId: 'cut', staffId: 'boris', customPrice: dec('55.5') },
      ]);
      expect(layers(lines[0])).toMatchObject({
        basePrice: '60.00',
        staffPrice: '80.00',
        chargedPrice: '80.00',
        customPrice: '55.50',
      });
    });
  });

  describe('session book', () => {
    it.each([ReadConsistency.CACHED, ReadConsistency.FRESH])(
      'reads the snapshot %s once per session',
      async (consistency) => {
        const { facade, load } = pricingFacade();
        const session = facade.open('location', modeOf(consistency));
        const book = await session.book();
        expect(await session.book()).toBe(book);
        await session.forSubject({
          kind: QuoteSubjectKind.SALE,
          orderId: null,
          clientId: null,
          promoCode: null,
          at: new Date(),
        }).book();
        expect(load).toHaveBeenCalledExactlyOnceWith('location', consistency, undefined);
      },
    );

    it('prices staff in minor units and a FIXED bundle as 0', async () => {
      const { facade } = pricingFacade(undefined, leveledSources);
      const book = await facade.open('location', PricingMode.PREVIEW).book();
      expect(book.staffPrice('cut', 'boris')).toBe(8000);
      expect(book.staffPrice('cut', 'dmitri')).toBe(7500);
      expect(book.staffPrice('cut', 'anna')).toBe(6000);
      expect(book.candidatePrice('cut', 'boris', 'fixed-bundle')).toBe(0);
      expect(book.candidatePrice('cut', 'boris', 'sum-bundle')).toBe(8000);
    });
  });

  describe('surcharges by the visit start', () => {
    // 2026-11-27 is a Friday; 2026-12-31 a Thursday.
    const FRIDAY_EVENING = priceRuleRecord({
      id: 'friday',
      name: 'Пятница вечер',
      weekdaysMask: 1 << 4,
      intervals: [[17 * 60, 24 * 60]],
    });
    const quoteAt = async (
      sources: PricingSnapshotServiceOptions,
      visit: { date: string; minute: number } | null,
    ) => {
      const { facade } = pricingFacade(undefined, sources);
      const { lines } = await quoteServices(facade, 
        'location',
        { bundleId: null, lines: [line('cut')], visit },
        ReadConsistency.FRESH,
      );
      return lines[0];
    };

    it.each([
      ['Friday 17:00', { date: '2026-11-27', minute: 17 * 60 }, '72.00'],
      ['Friday 16:00', { date: '2026-11-27', minute: 16 * 60 }, '60.00'],
      ['Thursday 17:00', { date: '2026-11-26', minute: 17 * 60 }, '60.00'],
      ['no visit time', null, '60.00'],
    ])('prices %s', async (_name, visit, expected) => {
      const price = await quoteAt({ rules: [FRIDAY_EVENING] }, visit);
      expect(price.listPrice.toFixed(2)).toBe(expected);
      expect(price.chargedPrice.toFixed(2)).toBe(expected);
    });

    it('records the surcharge as an adjustment of the line', async () => {
      const price = await quoteAt(
        { rules: [FRIDAY_EVENING] },
        { date: '2026-11-27', minute: 18 * 60 },
      );
      expect(price.adjustments).toEqual([
        expect.objectContaining({
          kind: 'SURCHARGE',
          ruleId: 'friday',
          amount: dec('12.00'),
        }),
      ]);
    });

    it('applies only the exclusive holiday rule on its date', async () => {
      const evening = priceRuleRecord({
        id: 'evening',
        intervals: [[17 * 60, 24 * 60]],
      });
      const newYearEve = priceRuleRecord({
        id: 'holiday',
        scheduleType: PriceScheduleType.HOLIDAYS,
        value: '10.00',
        dates: ['2026-12-31'],
        holidayExclusive: true,
      });
      const sources = { rules: [evening, newYearEve] };
      const holiday = await quoteAt(sources, {
        date: '2026-12-31',
        minute: 18 * 60,
      });
      expect(holiday.listPrice.toFixed(2)).toBe('66.00');
      expect(holiday.adjustments.map((item) => item.ruleId)).toEqual([
        'holiday',
      ]);
      const ordinary = await quoteAt(sources, {
        date: '2026-12-30',
        minute: 18 * 60,
      });
      expect(ordinary.listPrice.toFixed(2)).toBe('72.00');
    });

    it('rounds a surcharged price to the location step', async () => {
      const price = await quoteAt(
        {
          rules: [priceRuleRecord({ value: '15.00' })],
          roundingStep: '5.00',
        },
        { date: '2026-11-27', minute: 10 * 60 },
      );
      // 60.00 + 15% = 69.00, rounded to 70.00.
      expect(price.listPrice.toFixed(2)).toBe('70.00');
      expect(
        price.adjustments.map((item) => [item.kind, item.amount.toFixed(2)]),
      ).toEqual([
        ['SURCHARGE', '9.00'],
        ['ROUNDING', '1.00'],
      ]);
    });
  });
});
