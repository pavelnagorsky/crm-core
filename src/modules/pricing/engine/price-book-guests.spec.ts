import { PriceAdjustmentKind } from './enums/price-adjustment-kind.enum.js';
import { PriceValueType } from './enums/price-value-type.enum.js';
import { LineQuote } from './interfaces/line-quote.interface.js';
import { PricingRuleEntry } from './interfaces/pricing-rule-entry.interface.js';
import { QuoteLineRequest } from './interfaces/quote-line-request.interface.js';
import { PriceBook } from './price-book.js';
import {
  pricingSnapshot,
  promotionRule,
  quoteContext,
  surchargeRule,
  visitAt,
  PRICING_TODAY,
} from './testing/pricing-snapshot.factory.js';

/**
 * Guests on a resource (docs/resources-rental-tech.md, 6). «sauna» is hourly: 40.00 an hour, up to 8
 * guests, 4 in the price, 5.00 an hour for each other one. «banya» is FIXED: 60.00 a visit, up to
 * 6 guests, 2 in the price, 10.00 a visit for each other one. UTC, step 1.00.
 */
const { PEOPLE, SURCHARGE, ROUNDING, PROMOTION, CLIENT_DISCOUNT } =
  PriceAdjustmentKind;
const WEDNESDAY = '2026-11-25';
const HOUR = 60;

function book(
  rules: PricingRuleEntry[] = [],
  saunaIncluded: number | null = 4,
): PriceBook {
  return new PriceBook(
    pricingSnapshot({
      services: { sauna: 4000, banya: 6000 },
      hourly: { sauna: 120 },
      people: {
        sauna: { max: 8, included: saunaIncluded ?? undefined, extra: 500 },
        banya: { max: 6, included: 2, extra: 1000 },
      },
      rules,
    }),
    PRICING_TODAY,
  );
}

function spanOf(time: string, minutes: number) {
  const startMs = Date.parse(`${WEDNESDAY}T${time}:00Z`);
  return { startMs, endMs: startMs + minutes * 60_000 };
}

function sauna(
  priceBook: PriceBook,
  time: string,
  minutes: number,
  people: number,
  context = false,
): LineQuote {
  const line: QuoteLineRequest = {
    serviceId: 'sauna',
    staffId: null,
    customPrice: null,
    span: spanOf(time, minutes),
    people,
  };
  return priceBook.quote({
    bundleId: null,
    lines: [line],
    visit: visitAt(WEDNESDAY, time),
    context: context ? quoteContext() : null,
  }).lines[0];
}

const kinds = (line: LineQuote) =>
  line.adjustments.map((item) => [item.kind, item.amount]);

/** Layers up to the list price. */
const listLayersSum = (line: LineQuote) =>
  line.basePrice +
  line.adjustments
    .filter((item) => item.kind !== PROMOTION && item.kind !== CLIENT_DISCOUNT)
    .reduce((sum, item) => sum + item.amount, 0);

const evening = (overrides: Partial<PricingRuleEntry> = {}) =>
  surchargeRule('evening', {
    name: 'Вечер',
    value: 3000,
    intervals: [{ start: 18 * HOUR, end: 24 * HOUR }],
    ...overrides,
  });

describe('PriceBook: guests on a resource', () => {
  it('an evening percent applies to the extra too', () => {
    // 6 guests: 40.00 + 2 x 5.00 = 50.00 an hour; 18-19 costs 65.00.
    const line = sauna(book([evening()]), '17:00', 120, 6);
    expect(line).toMatchObject({ staffPrice: 8000, listPrice: 11500 });
    expect(kinds(line)).toEqual([
      [PEOPLE, 2000],
      [SURCHARGE, 1500],
    ]);
    expect(line.adjustments[0].title).toBe('4 в цене, доплата за 2 гостей');
  });

  it('the price of an hour where the line starts has the guests and the surcharge of that moment', () => {
    const line = (time: string): QuoteLineRequest => ({
      serviceId: 'sauna',
      staffId: null,
      customPrice: null,
      span: spanOf(time, 120),
      people: 6,
    });
    const priceBook = book([evening()]);
    const visit = visitAt(WEDNESDAY, '17:00');
    // 40.00 + 2 x 5.00 = 50.00; after 18:00 +30% = 65.00.
    expect(priceBook.hourRateAt(line('17:00'), null, visit)).toBe(5000);
    expect(priceBook.hourRateAt(line('18:30'), null, visit)).toBe(6500);
    expect(
      priceBook.hourRateAt(
        { serviceId: 'banya', staffId: null, customPrice: null, people: 6 },
        null,
        visit,
      ),
    ).toBeNull();
  });

  it('an amount surcharge stays per hour', () => {
    const line = sauna(
      book([evening({ valueType: PriceValueType.AMOUNT, value: 500 })]),
      '17:00',
      120,
      6,
    );
    expect(line.listPrice).toBe(10500);
    expect(kinds(line)).toEqual([
      [PEOPLE, 2000],
      [SURCHARGE, 500],
    ]);
  });

  it('a promotion on part of the line takes its share with the guests', () => {
    const late = promotionRule('late', {
      value: 2000,
      intervals: [{ start: 18 * HOUR, end: 24 * HOUR }],
    });
    // 18-19 costs 50.00 with the guests: -20% is 10.00.
    const line = sauna(book([late]), '17:00', 120, 6, true);
    expect(line).toMatchObject({
      listPrice: 10000,
      discountTotal: 1000,
      chargedPrice: 9000,
    });
    expect(line.discount?.kind).toBe(PROMOTION);
  });

  it('a FIXED service adds the extra once per visit, surcharges see it', () => {
    const quote = (people: number, rules: PricingRuleEntry[] = []) =>
      book(rules).quote({
        bundleId: null,
        lines: [
          { serviceId: 'banya', staffId: null, customPrice: null, people },
        ],
        visit: visitAt(WEDNESDAY, '12:00'),
        context: null,
      }).lines[0];
    const plain = quote(5);
    expect(plain.listPrice).toBe(9000);
    expect(kinds(plain)).toEqual([[PEOPLE, 3000]]);
    expect(plain.adjustments[0].title).toBe('2 в цене, доплата за 3 гостей');
    const surcharged = quote(5, [surchargeRule('all')]);
    expect(surcharged.listPrice).toBe(9900);
    expect(kinds(surcharged)).toEqual([
      [PEOPLE, 3000],
      [SURCHARGE, 900],
    ]);
    expect(quote(2).adjustments).toEqual([]);
  });

  it('rounds by the step only when the guests changed the price', () => {
    // 50 minutes: 40.00 x 50/60 = 33.33 stays; with a guest over 45.00 x 50/60 = 37.50 -> 38.00.
    const without = sauna(book(), '12:00', 50, 4);
    expect(without).toMatchObject({ listPrice: 3333, adjustments: [] });
    const withGuest = sauna(book(), '12:00', 50, 5);
    expect(withGuest.listPrice).toBe(3800);
    expect(kinds(withGuest)).toEqual([
      [PEOPLE, 417],
      [ROUNDING, 50],
    ]);
    expect(withGuest.adjustments[0].title).toBe('4 в цене, доплата за 1 гостя');
    expect(listLayersSum(withGuest)).toBe(withGuest.listPrice);
  });

  it('no PEOPLE layer when every guest is in the price or the count is not over', () => {
    expect(sauna(book([], null), '12:00', 120, 8).adjustments).toEqual([]);
    expect(sauna(book(), '12:00', 120, 0).adjustments).toEqual([]);
  });

  it('«Проверка цены» shows the extra of an hour on each segment', () => {
    const explanation = book([evening()]).explain({
      bundleId: null,
      lines: [
        {
          serviceId: 'sauna',
          staffId: null,
          customPrice: null,
          span: spanOf('17:00', 120),
          people: 6,
        },
      ],
      visit: visitAt(WEDNESDAY, '17:00'),
      context: null,
    });
    expect(explanation.segments[0]).toEqual([
      expect.objectContaining({
        hourPrice: 4000,
        extraHourPrice: 1000,
        rate: 5000,
      }),
      expect.objectContaining({
        hourPrice: 4000,
        extraHourPrice: 1000,
        rate: 6500,
      }),
    ]);
  });

  it('layers add up to the list price on 1000 random lines with guests', () => {
    let seed = 20261219;
    const random = (max: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % max;
    };
    for (let run = 0; run < 1000; run += 1) {
      const rules = Array.from({ length: random(3) }, (_, index) => {
        const start = random(24) * 30;
        return surchargeRule(`r${index}`, {
          valueType:
            random(2) === 0 ? PriceValueType.PERCENT : PriceValueType.AMOUNT,
          value: 1 + random(5000),
          intervals: [
            { start, end: start + 30 + random(1440 - start - 30 + 1) },
          ],
        });
      });
      const max = 2 + random(49);
      const priceBook = new PriceBook(
        pricingSnapshot({
          services: { sauna: 1 + random(10_000) },
          hourly: { sauna: 60 },
          people: {
            sauna: { max, included: 1 + random(max), extra: random(3000) },
          },
          rules,
          roundingStep: [1, 50, 100][random(3)],
        }),
        PRICING_TODAY,
      );
      const time = `${String(random(24)).padStart(2, '0')}:${String(random(12) * 5).padStart(2, '0')}`;
      const line = sauna(
        priceBook,
        time,
        5 * (1 + random(288)),
        1 + random(max),
      );
      expect(listLayersSum(line)).toBe(line.listPrice);
      const people = line.adjustments.find((item) => item.kind === PEOPLE);
      expect(people === undefined || people.amount > 0).toBe(true);
    }
  });
});

describe('guest extra of a service', () => {
  it('gives the extra over the included guests per hour or per visit', () => {
    const priceBook = book();
    expect(priceBook.guestExtra('sauna', 6)).toBe(1000);
    expect(priceBook.guestExtra('sauna', 4)).toBe(0);
    expect(priceBook.guestExtra('banya', 5)).toBe(3000);
  });
});
