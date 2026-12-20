import { AbonementChoiceMode } from './enums/abonement-choice-mode.enum.js';
import { PriceAdjustmentKind } from './enums/price-adjustment-kind.enum.js';
import { PriceValueType } from './enums/price-value-type.enum.js';
import { PromotionClientFilter } from './enums/promotion-client-filter.enum.js';
import { PricingAbonementEntry } from './interfaces/pricing-abonement-entry.interface.js';
import { PricingRuleEntry } from './interfaces/pricing-rule-entry.interface.js';
import { QuoteContext } from './interfaces/quote-context.interface.js';
import { LineQuote } from './interfaces/line-quote.interface.js';
import { PriceBook } from './price-book.js';
import {
  pricingSnapshot,
  promotionRule,
  quoteContext,
  quoteLine,
  visitAt,
  PRICING_TODAY,
} from './testing/pricing-snapshot.factory.js';

/**
 * Seats of a group service (docs/companies-groups-tech.md, 7.1): yoga 20.00 a seat. The first
 * seat is the client's, the rest are guests'.
 */
function seats(
  people: number,
  options: {
    rules?: PricingRuleEntry[];
    context?: Partial<QuoteContext>;
    customPrice?: number;
    price?: number;
  } = {},
): LineQuote {
  const book = new PriceBook(
    pricingSnapshot({
      services: { yoga: options.price ?? 2000 },
      bundles: [],
      groups: ['yoga'],
      rules: options.rules,
    }),
    PRICING_TODAY,
  );
  const quote = book.quote({
    bundleId: null,
    lines: [{ ...quoteLine('yoga', options.customPrice ?? null), people }],
    visit: visitAt('2026-12-10', '19:00'),
    context: quoteContext(options.context),
  });
  expect(quote.lines).toHaveLength(1);
  expect(quote.total).toBe(quote.lines[0].total);
  return quote.lines[0];
}

const ABONEMENT: PricingAbonementEntry = {
  accountId: 'account-1',
  name: 'Йога ×8',
  issuedAtMs: Date.UTC(2026, 9, 1),
  validUntil: '2027-01-31',
  lastDay: '2027-01-31',
  freezes: [],
  levelIds: [],
  counters: [
    {
      counterId: 'counter-yoga',
      title: 'Йога',
      total: 8,
      balance: 8,
      reserved: 0,
      visitPrice: 1500,
      serviceIds: ['yoga'],
    },
  ],
};

const MEMBER: QuoteContext['client'] = {
  known: true,
  isNew: true,
  birthday: null,
  servicesDiscountBp: 1000,
  productsDiscountBp: null,
  servicesDiscountSource: null,
  productsDiscountSource: null,
  levelName: null,
};

describe('PriceBook: seats of a group service', () => {
  it('costs the price of a seat times the seats', () => {
    expect(seats(1)).toMatchObject({ listPrice: 2000, total: 2000 });
    expect(seats(3)).toMatchObject({
      basePrice: 6000,
      listPrice: 6000,
      chargedPrice: 6000,
      total: 6000,
    });
  });

  it('three seats by an abonement: one visit and two seats at the price', () => {
    const line = seats(3, { context: { abonements: [ABONEMENT] } });
    expect(line.abonement).toMatchObject({
      accountId: 'account-1',
      remaining: 7,
    });
    expect(line.total).toBe(4000);
    expect(
      line.adjustments.filter(
        (layer) => layer.kind === PriceAdjustmentKind.ABONEMENT,
      ),
    ).toEqual([expect.objectContaining({ amount: -2000 })]);
  });

  it('«Без абонемента» prices every seat', () => {
    const line = seats(3, {
      context: {
        abonements: [ABONEMENT],
        abonementChoice: {
          0: { mode: AbonementChoiceMode.NONE, accountId: null },
        },
      },
    });
    expect(line.abonement).toBeNull();
    expect(line.total).toBe(6000);
  });

  it('the personal discount reaches only the seat of the client', () => {
    expect(seats(3, { context: { client: MEMBER } })).toMatchObject({
      discountTotal: 200,
      total: 5800,
    });
  });

  it('a promotion for new clients reaches only the seat of the client', () => {
    const line = seats(3, {
      rules: [
        promotionRule(
          'new',
          { value: 2000 },
          { clientFilter: PromotionClientFilter.NEW },
        ),
      ],
      context: { client: MEMBER },
    });
    expect(line).toMatchObject({ discountTotal: 400, total: 5600 });
    expect(line.discount).toMatchObject({ ruleId: 'new', amount: -400 });
    expect(line.ineligible).toEqual([]);
  });

  it('a fixed discount and the rounding go by the seat', () => {
    const fixed = promotionRule('fixed', {
      valueType: PriceValueType.AMOUNT,
      value: 500,
    });
    expect(seats(3, { rules: [fixed] }).total).toBe(4500);
    const percent = promotionRule('percent', { value: 1000 });
    const one = seats(1, { rules: [percent], price: 2350 }).total;
    expect(seats(3, { rules: [percent], price: 2350 }).total).toBe(one * 3);
  });

  it('a custom price is for the whole line', () => {
    expect(seats(3, { customPrice: 3000 })).toMatchObject({
      listPrice: 6000,
      customPrice: 3000,
      total: 3000,
    });
  });
});
