import { TimeUtils } from '../../../shared/time/time.utils.js';
import { CalendarDayParser } from './compile/calendar-day.parser.js';
import { PriceAdjustmentKind } from './enums/price-adjustment-kind.enum.js';
import { PriceRuleSkipReason } from './enums/price-rule-skip-reason.enum.js';
import { PriceScheduleType } from './enums/price-schedule-type.enum.js';
import { PriceValueType } from './enums/price-value-type.enum.js';
import { PromoCodeStatus } from './enums/promo-code-status.enum.js';
import { LineQuote } from './interfaces/line-quote.interface.js';
import { LineSpan } from './interfaces/line-span.interface.js';
import { PricingRuleEntry } from './interfaces/pricing-rule-entry.interface.js';
import { PricingSnapshot } from './interfaces/pricing-snapshot.interface.js';
import { QuoteLineRequest } from './interfaces/quote-line-request.interface.js';
import { PriceBook } from './price-book.js';
import {
  priceLevel,
  pricingSnapshot,
  pricingStaff,
  promotionRule,
  quoteContext,
  surchargeRule,
  visitAt,
  weekdays,
  PRICING_TODAY,
} from './testing/pricing-snapshot.factory.js';

/**
 * Hourly lines (docs/resources-rental-tech.md, 5.2; tests 3, 4, 6, 7 of section 9). «Пул» costs
 * 25.00 an hour, 120 minutes by default; «cut» is a FIXED service of 60.00. Minsk is UTC+3 all
 * year. 2026-11-25 is a Wednesday, 2026-11-27 a Friday.
 */
const { PERCENT, AMOUNT } = PriceValueType;
const { SURCHARGE, ROUNDING, STAFF, LEVEL, PROMOTION } = PriceAdjustmentKind;
const R = PriceRuleSkipReason;
const MINSK = 'Europe/Minsk';
const WEDNESDAY = '2026-11-25';
const FRIDAY = '2026-11-27';
const SATURDAY = '2026-11-28';
const HOUR = 60;

function snapshot(
  rules: PricingRuleEntry[] = [],
  overrides: Partial<PricingSnapshot> = {},
  roundingStep = 100,
  timezone = MINSK,
): PricingSnapshot {
  return {
    ...pricingSnapshot({
      services: { pool: 2500, cut: 6000 },
      hourly: { pool: 120 },
      rules,
      roundingStep,
      timezone,
      levels: [priceLevel('vip', 'VIP')],
      levelPrices: { pool: { vip: 4000 } },
      staff: [
        pricingStaff('table1', null, { pool: 3000 }, 'Стол 1'),
        pricingStaff('table2', 'vip', {}, 'Стол 2'),
        pricingStaff('table3'),
      ],
    }),
    ...overrides,
  };
}

function book(
  rules: PricingRuleEntry[] = [],
  roundingStep = 100,
  timezone = MINSK,
): PriceBook {
  return new PriceBook(snapshot(rules, {}, roundingStep, timezone), PRICING_TODAY);
}

/** A span from a local start in the zone, `minutes` long. */
function spanOf(
  date: string,
  time: string,
  minutes: number,
  timezone = MINSK,
): LineSpan {
  const startMs = TimeUtils.localToUtc(`${date}T${time}:00`, timezone).getTime();
  return { startMs, endMs: startMs + minutes * 60_000 };
}

function poolLine(
  span: LineSpan,
  staffId: string | null = 'table3',
): QuoteLineRequest {
  return { serviceId: 'pool', staffId, customPrice: null, span };
}

function quoteLine(
  priceBook: PriceBook,
  date: string,
  time: string,
  minutes: number,
  options: { staffId?: string | null; context?: boolean; promoCode?: string } = {},
): LineQuote {
  return priceBook.quote({
    bundleId: null,
    lines: [poolLine(spanOf(date, time, minutes), options.staffId ?? 'table3')],
    visit: visitAt(date, time),
    context: options.context
      ? quoteContext({ promoCode: options.promoCode ?? null })
      : null,
  }).lines[0];
}

const evening = (overrides: Partial<PricingRuleEntry> = {}) =>
  surchargeRule('evening', {
    name: 'Вечер',
    value: 3000,
    intervals: [{ start: 18 * HOUR, end: 24 * HOUR }],
    ...overrides,
  });

const kinds = (line: LineQuote) =>
  line.adjustments.map((item) => [item.kind, item.ruleId, item.amount]);

/** Layers of a line add up to its list price. */
const layersSum = (line: LineQuote) =>
  line.basePrice +
  line.adjustments
    .filter((item) => item.kind !== PROMOTION && item.kind !== PriceAdjustmentKind.CLIENT_DISCOUNT)
    .reduce((sum, item) => sum + item.amount, 0);

describe('PriceBook: hourly lines', () => {
  describe('price by segments (test 3)', () => {
    it('50 minutes without rules cost to the kopeck: 25.00 x 50/60 = 20.83, no step', () => {
      const line = quoteLine(book(), WEDNESDAY, '12:00', 50);
      expect(line).toMatchObject({
        basePrice: 2083,
        staffPrice: 2083,
        listPrice: 2083,
        total: 2083,
      });
      expect(line.adjustments).toEqual([]);
    });

    it('a percent across an edge: 17-19 with +30% from 18:00 is 57.50, 58.00 with the step', () => {
      const line = quoteLine(book([evening()]), WEDNESDAY, '17:00', 120);
      expect(line).toMatchObject({ staffPrice: 5000, listPrice: 5800 });
      expect(kinds(line)).toEqual([
        [SURCHARGE, 'evening', 750],
        [ROUNDING, null, 50],
      ]);
    });

    it('an amount per hour: +5.00 an hour from 18:00 on 17:30-19:00', () => {
      const line = quoteLine(
        book([evening({ valueType: AMOUNT, value: 500 })]),
        WEDNESDAY,
        '17:30',
        90,
      );
      // 25.00 x 1.5 + 5.00 x 1 = 42.50, then the step.
      expect(kinds(line)).toEqual([
        [SURCHARGE, 'evening', 500],
        [ROUNDING, null, 50],
      ]);
      expect(line.listPrice).toBe(4300);
    });

    it('two surcharges add up on their own segments', () => {
      const line = quoteLine(
        book([evening(), surchargeRule('always', { name: 'Всегда', value: 1000 })]),
        WEDNESDAY,
        '17:00',
        120,
      );
      expect(kinds(line)).toEqual([
        [SURCHARGE, 'always', 500],
        [SURCHARGE, 'evening', 750],
        [ROUNDING, null, 50],
      ]);
      expect(line.listPrice).toBe(6300);
    });

    it('an exclusive holiday works on the date of its segment', () => {
      const holiday = surchargeRule('holiday', {
        name: 'Новый год',
        scheduleType: PriceScheduleType.HOLIDAYS,
        dates: ['2027-01-01'],
        holidayExclusive: true,
        value: 5000,
      });
      const always = surchargeRule('always', { name: 'Всегда', value: 1000 });
      const line = quoteLine(book([holiday, always], 1), '2026-12-31', '23:00', 120);
      // 31 Dec: 25.00 + 10%; 1 Jan: only the exclusive holiday, 25.00 + 50%.
      expect(kinds(line)).toEqual([
        [SURCHARGE, 'always', 250],
        [SURCHARGE, 'holiday', 1250],
      ]);
      expect(line.listPrice).toBe(6500);
    });

    it('a promotion «до 16:00 -20%» discounts only the covered part', () => {
      const morning = promotionRule('morning', {
        value: 2000,
        intervals: [{ start: 0, end: 16 * HOUR }],
      });
      const line = quoteLine(book([morning]), WEDNESDAY, '15:00', 120, {
        context: true,
      });
      // 15-16 costs 25.00: -20% is 5.00.
      expect(line).toMatchObject({
        listPrice: 5000,
        discountTotal: 500,
        chargedPrice: 4500,
      });
      expect(line.discount).toMatchObject({ kind: PROMOTION, ruleId: 'morning' });
    });

    it('a promotion «от 180 минут» holds only for a long enough line', () => {
      const long = promotionRule('long', { value: 1000 }, { minDurationMinutes: 180 });
      const short = quoteLine(book([long]), WEDNESDAY, '12:00', 120, { context: true });
      expect(short.discount).toBeNull();
      expect(short.ineligible).toEqual([
        { ruleId: 'long', title: 'long', reason: R.DURATION_TOO_SHORT },
      ]);
      const enough = quoteLine(book([long]), WEDNESDAY, '12:00', 180, { context: true });
      // 75.00 - 10% = 67.50, down to the step.
      expect(enough).toMatchObject({ listPrice: 7500, chargedPrice: 6700, discountTotal: 800 });
    });

    it('rounds once per line: three segments of 20 minutes do not lose a kopeck', () => {
      const edges = surchargeRule('edges', {
        enabled: false,
        intervals: [
          { start: 1000, end: 1020 },
          { start: 1040, end: 1100 },
        ],
      });
      const always = surchargeRule('always', { name: 'Всегда', value: 1000 });
      const priceBook = new PriceBook(
        snapshot([edges, always], {
          services: [
            {
              id: 'pool',
              categoryId: null,
              price: 1000,
              levelPrices: {},
              hourly: true,
              durationMinutes: 60,
              group: false,
              peopleMax: null,
              peopleIncluded: null,
              extraPersonPrice: null,
            },
          ],
        }, 1),
        PRICING_TODAY,
      );
      const explanation = priceBook.explain({
        bundleId: null,
        lines: [poolLine(spanOf(WEDNESDAY, '16:40', 60))],
        visit: visitAt(WEDNESDAY, '16:40'),
      });
      expect(explanation.segments[0]?.map((segment) => segment.minutes)).toEqual([20, 20, 20]);
      // 3 x (3.3333 + 0.3333) = 11.00 exactly.
      expect(explanation.quote.lines[0]).toMatchObject({ staffPrice: 1000, listPrice: 1100 });
      expect(kinds(explanation.quote.lines[0])).toEqual([[SURCHARGE, 'always', 100]]);
    });

    it('a personal and a level price of a resource are prices of an hour', () => {
      const personal = quoteLine(book(), WEDNESDAY, '12:00', 60, { staffId: 'table1' });
      expect(personal).toMatchObject({ basePrice: 2500, staffPrice: 3000, listPrice: 3000 });
      expect(kinds(personal)).toEqual([[STAFF, null, 500]]);
      const level = quoteLine(book(), WEDNESDAY, '12:00', 30, { staffId: 'table2' });
      expect(level).toMatchObject({ basePrice: 1250, staffPrice: 2000, listPrice: 2000 });
      expect(kinds(level)).toEqual([[LEVEL, null, 750]]);
    });

    it('a FIXED line keeps the rule of the visit start, a span changes nothing', () => {
      const priceBook = book([evening()]);
      const fixed = (span?: LineSpan) =>
        priceBook.quote({
          bundleId: null,
          lines: [{ serviceId: 'cut', staffId: null, customPrice: null, span }],
          visit: visitAt(WEDNESDAY, '17:00'),
        }).lines[0];
      expect(fixed(spanOf(WEDNESDAY, '17:00', 120))).toEqual(fixed());
      expect(fixed()).toMatchObject({ listPrice: 6000, adjustments: [] });
      const evening18 = priceBook.quote({
        bundleId: null,
        lines: [{ serviceId: 'cut', staffId: null, customPrice: null }],
        visit: visitAt(WEDNESDAY, '18:00'),
      }).lines[0];
      expect(kinds(evening18)).toEqual([[SURCHARGE, 'evening', 1800]]);
    });

    it('without a span: the default length from the visit start, or its own minutes', () => {
      const priceBook = book([evening()]);
      const line = (minutes?: number) =>
        priceBook.quote({
          bundleId: null,
          lines: [{ serviceId: 'pool', staffId: null, customPrice: null, minutes }],
          visit: visitAt(WEDNESDAY, '17:00'),
        }).lines[0];
      expect(line().listPrice).toBe(5800);
      expect(line(60).listPrice).toBe(2500);
      // No time at all: the length without rules.
      expect(
        priceBook.quote({
          bundleId: null,
          lines: [{ serviceId: 'pool', staffId: null, customPrice: null, minutes: 90 }],
          visit: null,
        }).total,
      ).toBe(3750);
    });
  });

  describe('segments by UTC moments (test 4)', () => {
    it('a line over the spring clock change lasts its real minutes', () => {
      const berlin = 'Europe/Berlin';
      const priceBook = book([], 100, berlin);
      const startMs = TimeUtils.localToUtc('2026-03-29T01:00:00', berlin).getTime();
      const endMs = TimeUtils.localToUtc('2026-03-29T04:00:00', berlin).getTime();
      const explanation = priceBook.explain({
        bundleId: null,
        lines: [poolLine({ startMs, endMs })],
        visit: visitAt('2026-03-29', '01:00'),
      });
      expect(
        explanation.segments[0]?.map(({ startMinute, minutes }) => [startMinute, minutes]),
      ).toEqual([
        [60, 60],
        [180, 60],
      ]);
      expect(explanation.quote.total).toBe(5000);
    });

    it('a weekday rule goes by the local date of each segment', () => {
      const saturday = CalendarDayParser.parse(SATURDAY).isoWeekday;
      const weekend = surchargeRule('weekend', {
        name: 'Выходные',
        value: 5000,
        weekdaysMask: weekdays(saturday),
      });
      const priceBook = book([weekend]);
      expect(quoteLine(priceBook, FRIDAY, '23:00', 60)).toMatchObject({
        listPrice: 2500,
        adjustments: [],
      });
      const overMidnight = quoteLine(priceBook, FRIDAY, '23:00', 120);
      expect(kinds(overMidnight)).toEqual([
        [SURCHARGE, 'weekend', 1250],
        [ROUNDING, null, 50],
      ]);
      expect(overMidnight.listPrice).toBe(6300);
    });
  });

  describe('layers (test 6)', () => {
    it('add up to the list price on 1000 random lines', () => {
      let seed = 20261218;
      const random = (max: number) => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed % max;
      };
      for (let run = 0; run < 1000; run += 1) {
        const rules = Array.from({ length: random(4) }, (_, index) => {
          const start = random(24) * 30;
          return surchargeRule(`r${index}`, {
            valueType: random(2) === 0 ? PERCENT : AMOUNT,
            value: 1 + random(5000),
            intervals: [{ start, end: start + 30 + random(1440 - start - 30 + 1) }],
          });
        });
        const priceBook = new PriceBook(
          snapshot(rules, {
            services: [
              {
                id: 'pool',
                categoryId: null,
                price: 1 + random(10_000),
                levelPrices: {},
                hourly: true,
                durationMinutes: 60,
                group: false,
                peopleMax: null,
                peopleIncluded: null,
                extraPersonPrice: null,
              },
            ],
          }, [1, 50, 100][random(3)]),
          PRICING_TODAY,
        );
        const line = quoteLine(
          priceBook,
          WEDNESDAY,
          TimeUtils.minutesToHHmm(random(288) * 5),
          5 * (1 + random(288)),
          { staffId: ['table1', 'table3', null][random(3)] },
        );
        expect(layersSum(line)).toBe(line.listPrice);
      }
    });

    it('the 17-19 example: 57.50 before the step and ROUNDING 0.50 at a step of 1.00', () => {
      const line = quoteLine(book([evening()]), WEDNESDAY, '17:00', 120);
      const rounding = line.adjustments.find((item) => item.kind === ROUNDING);
      expect(line.listPrice - (rounding?.amount ?? 0)).toBe(5750);
      expect(rounding?.amount).toBe(50);
    });
  });

  describe('coverage (test 7)', () => {
    const autumn = promotionRule(
      'autumn',
      { value: 2000, intervals: [{ start: 18 * HOUR, end: 24 * HOUR }] },
      { promoCode: 'AUTUMN', minVisitTotal: 5000 },
    );
    const request = (time: string) => ({
      bundleId: null,
      lines: [poolLine(spanOf(WEDNESDAY, time, 120))],
      visit: visitAt(WEDNESDAY, time),
      context: quoteContext({ promoCode: 'autumn' }),
    });

    it('a surcharge, a promotion, the promo code and the minimum see the same segments', () => {
      const explanation = book([evening(), autumn]).explain(request('17:00'));
      const [line] = explanation.quote.lines;
      // 18-19 costs 32.50 with the surcharge: -20% is 6.50; 51.50 down to 51.00.
      expect(line).toMatchObject({ listPrice: 5800, chargedPrice: 5100, discountTotal: 700 });
      expect(explanation.quote.promoCode?.status).toBe(PromoCodeStatus.APPLIED);
      expect(explanation.notApplied).toEqual([]);
    });

    it('a line outside every interval: each check says OUT_OF_INTERVAL', () => {
      const explanation = book([evening(), autumn]).explain(request('15:00'));
      expect(explanation.quote.lines[0].discount).toBeNull();
      expect(explanation.notApplied.map((item) => [item.ruleId, item.reason])).toEqual([
        ['evening', R.OUT_OF_INTERVAL],
        ['autumn', R.OUT_OF_INTERVAL],
      ]);
      expect(explanation.quote.promoCode).toMatchObject({
        status: PromoCodeStatus.NOT_APPLICABLE,
        reason: R.OUT_OF_INTERVAL,
      });
    });

    it('the minimum compares the list price of the visit', () => {
      const explanation = book([autumn]).explain({
        ...request('18:00'),
        lines: [poolLine(spanOf(WEDNESDAY, '18:00', 60))],
      });
      expect(explanation.quote.promoCode).toMatchObject({
        status: PromoCodeStatus.NOT_APPLICABLE,
        reason: R.BELOW_MIN_TOTAL,
      });
    });

    it('«Проверка цены» explains a too short line', () => {
      const long = promotionRule('long', { value: 1000 }, { minDurationMinutes: 180 });
      const explanation = book([long]).explain(request('12:00'));
      expect(explanation.notApplied).toEqual([
        expect.objectContaining({ ruleId: 'long', reason: R.DURATION_TOO_SHORT }),
      ]);
      expect(explanation.segments[0]).toEqual([
        {
          date: WEDNESDAY,
          startMinute: 12 * HOUR,
          minutes: 120,
          hourPrice: 2500,
          extraHourPrice: 0,
          rate: 2500,
          ruleIds: [],
        },
      ]);
    });
  });

  describe('prices over time', () => {
    it('«от» of an hourly service is the price of an hour', () => {
      const priceBook = book([evening()]);
      const scope = {
        bundleId: null,
        lines: [{ serviceId: 'pool', staffId: null, customPrice: null }],
      };
      expect(priceBook.priceRange(scope, [WEDNESDAY])).toEqual({ min: 2500, max: 3300 });
      expect(
        priceBook.daySegments(scope, WEDNESDAY).map((segment) => [
          segment.startMinute,
          segment.quote.total,
        ]),
      ).toEqual([
        [0, 2500],
        [18 * HOUR, 3300],
      ]);
    });

    it('a chosen length is priced from every start where the price may change', () => {
      const priceBook = book([evening()]);
      expect(
        priceBook.priceRange(
          {
            bundleId: null,
            lines: [{ serviceId: 'pool', staffId: null, customPrice: null, minutes: 120 }],
          },
          [WEDNESDAY],
        ),
      ).toEqual({ min: 5000, max: 6500 });
    });

    it('a candidate with a context is priced over its span', () => {
      const morning = promotionRule('morning', {
        value: 2000,
        intervals: [{ start: 0, end: 16 * HOUR }],
      });
      expect(
        book([morning]).candidatePrice(
          'pool',
          'table3',
          null,
          visitAt(WEDNESDAY, '15:00'),
          quoteContext(),
          { span: spanOf(WEDNESDAY, '15:00', 120) },
        ),
      ).toBe(4500);
    });

    it('spanAt gives the moments of a local start in the location zone', () => {
      expect(book().spanAt(visitAt(WEDNESDAY, '17:00'), 90)).toEqual(
        spanOf(WEDNESDAY, '17:00', 90),
      );
    });
  });
});
