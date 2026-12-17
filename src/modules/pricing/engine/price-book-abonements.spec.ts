import { AbonementChoiceMode } from './enums/abonement-choice-mode.enum.js';
import { AbonementUnusableReason } from './enums/abonement-unusable-reason.enum.js';
import { PriceAdjustmentKind } from './enums/price-adjustment-kind.enum.js';
import { AbonementLineChoice } from './interfaces/abonement-line-choice.interface.js';
import { PricingAbonementCounter } from './interfaces/pricing-abonement-counter.interface.js';
import { PricingAbonementEntry } from './interfaces/pricing-abonement-entry.interface.js';
import { VisitQuote } from './interfaces/visit-quote.interface.js';
import { PriceBook } from './price-book.js';
import {
  fixedBundle,
  priceLevel,
  pricingSnapshot,
  pricingStaff,
  quoteContext,
  quoteLine,
  sumBundle,
  visitAt,
  PRICING_TODAY,
} from './testing/pricing-snapshot.factory.js';

/**
 * Abonements in the price of a visit (docs/loyalty-stage3-api.md, section 5). Catalog: cut
 * 60.00, color 90.00, wash 15.00; anna on the default level, boris on Senior (cut 80.00).
 */
const book = new PriceBook(
  pricingSnapshot({
    services: { cut: 6000, color: 9000, wash: 1500 },
    levels: [priceLevel('base', 'Базовый', true), priceLevel('senior', 'Старший')],
    levelPrices: { cut: { senior: 8000 } },
    staff: [pricingStaff('anna'), pricingStaff('boris', 'senior')],
    bundles: [
      sumBundle('sum-bundle', ['cut', 'color']),
      fixedBundle('fixed-bundle', 12000, ['cut', 'color']),
    ],
  }),
  PRICING_TODAY,
);

const VISIT_DATE = '2026-12-10';

function counter(
  overrides: Partial<PricingAbonementCounter> = {},
): PricingAbonementCounter {
  return {
    counterId: 'counter-cut',
    title: 'Стрижка',
    total: 10,
    balance: 10,
    reserved: 0,
    visitPrice: 4500,
    serviceIds: ['cut'],
    ...overrides,
  };
}

function abonement(
  overrides: Partial<PricingAbonementEntry> = {},
): PricingAbonementEntry {
  return {
    accountId: 'account-1',
    name: 'Стрижки ×10',
    issuedAtMs: Date.UTC(2026, 9, 1),
    validUntil: '2027-01-31',
    lastDay: '2027-01-31',
    freezes: [],
    levelIds: ['base'],
    counters: [counter()],
    ...overrides,
  };
}

function quote(
  abonements: PricingAbonementEntry[],
  lines: {
    serviceId: string;
    staffId?: string;
    customPrice?: number;
    clientShare?: boolean;
  }[],
  options: {
    choice?: Record<number, AbonementLineChoice>;
    bundleId?: string | null;
    date?: string;
    promoCode?: string | null;
  } = {},
): VisitQuote {
  return book.quote({
    bundleId: options.bundleId ?? null,
    lines: lines.map((line) => ({
      ...quoteLine(line.serviceId, line.customPrice ?? null, line.staffId ?? 'anna'),
      ...(line.clientShare !== undefined && { clientShare: line.clientShare }),
    })),
    visit: visitAt(options.date ?? VISIT_DATE, '12:00'),
    context: quoteContext({
      abonements,
      abonementChoice: options.choice,
      promoCode: options.promoCode ?? null,
      client: {
        known: true,
        isNew: false,
        birthday: null,
        servicesDiscountBp: 1000,
        productsDiscountBp: null,
        servicesDiscountSource: null,
        productsDiscountSource: null,
        levelName: null,
      },
    }),
  });
}

describe('PriceBook: abonements', () => {
  describe('the ABONEMENT layer', () => {
    it('takes the whole list price: no client discount, chargedPrice 0', () => {
      const [line] = quote([abonement()], [{ serviceId: 'cut' }]).lines;
      expect(line.listPrice).toBe(6000);
      expect(line.discountTotal).toBe(6000);
      expect(line.chargedPrice).toBe(0);
      expect(line.total).toBe(0);
      expect(line.discount).toBeNull();
      expect(line.adjustments.at(-1)).toMatchObject({
        kind: PriceAdjustmentKind.ABONEMENT,
        title: 'По абонементу «Стрижки ×10»',
        publicTitle: 'По абонементу',
        amount: -6000,
      });
      expect(line.abonement).toEqual({
        accountId: 'account-1',
        counterId: 'counter-cut',
        name: 'Стрижки ×10',
        visitPrice: 4500,
        remaining: 9,
        total: 10,
        validUntil: '2027-01-31',
      });
      expect(line.abonementChoice).toBe(AbonementChoiceMode.AUTO);
    });

    it('leaves a service outside the composition at its price with the client discount', () => {
      const [line] = quote([abonement()], [{ serviceId: 'wash' }]).lines;
      expect(line.abonement).toBeNull();
      expect(line.abonementOptions).toEqual([]);
      expect(line.chargedPrice).toBeLessThan(1500);
    });

    it('NONE («Без абонемента») prices the line as usual and still offers the abonement', () => {
      const [line] = quote([abonement()], [{ serviceId: 'cut' }], {
        choice: { 0: { mode: AbonementChoiceMode.NONE, accountId: null } },
      }).lines;
      expect(line.abonement).toBeNull();
      expect(line.chargedPrice).toBe(5400);
      expect(line.abonementChoice).toBe(AbonementChoiceMode.NONE);
      expect(line.abonementOptions).toEqual([
        expect.objectContaining({ accountId: 'account-1', usable: true, remaining: 10 }),
      ]);
    });

    it('AUTO skips a line with a custom price', () => {
      const [line] = quote([abonement()], [{ serviceId: 'cut', customPrice: 3000 }]).lines;
      expect(line.abonement).toBeNull();
      expect(line.customPrice).toBe(3000);
    });
  });

  describe('AUTO order', () => {
    it('takes the abonement that ends first, then the one sold first', () => {
      const late = abonement({ accountId: 'late', lastDay: '2027-03-01', validUntil: '2027-03-01' });
      const early = abonement({ accountId: 'early', lastDay: '2027-01-15', validUntil: '2027-01-15' });
      const [line] = quote([late, early], [{ serviceId: 'cut' }]).lines;
      expect(line.abonement?.accountId).toBe('early');
      expect(line.abonementOptions.map((option) => option.accountId)).toEqual([
        'early',
        'late',
      ]);

      const second = abonement({ accountId: 'second', issuedAtMs: Date.UTC(2026, 9, 5) });
      const first = abonement({ accountId: 'first', issuedAtMs: Date.UTC(2026, 9, 2) });
      expect(quote([second, first], [{ serviceId: 'cut' }]).lines[0].abonement?.accountId).toBe(
        'first',
      );
    });

    it('a term not started counts by its last day (deadline + term)', () => {
      const notStarted = abonement({ accountId: 'not-started', validUntil: null, lastDay: '2027-01-10' });
      const started = abonement({ accountId: 'started', lastDay: '2027-01-31' });
      const [line] = quote([started, notStarted], [{ serviceId: 'cut' }]).lines;
      expect(line.abonement).toMatchObject({ accountId: 'not-started', validUntil: null });
    });

    it('lines of one booking reserve visits in turn: one free visit goes to the first line', () => {
      const lines = quote(
        [abonement({ counters: [counter({ balance: 3, reserved: 2 })] })],
        [{ serviceId: 'cut' }, { serviceId: 'cut' }],
      ).lines;
      expect(lines[0].abonement).toMatchObject({ remaining: 0 });
      expect(lines[1].abonement).toBeNull();
      expect(lines[1].chargedPrice).toBe(5400);
      expect(lines[1].abonementOptions[0]).toMatchObject({
        usable: false,
        reason: AbonementUnusableReason.NO_FREE_VISITS,
        remaining: 0,
      });
    });

    it('a second abonement takes the next line when the first runs out', () => {
      const lines = quote(
        [
          abonement({ accountId: 'a', lastDay: '2027-01-01', counters: [counter({ counterId: 'ca', balance: 1 })] }),
          abonement({ accountId: 'b', lastDay: '2027-02-01', counters: [counter({ counterId: 'cb' })] }),
        ],
        [{ serviceId: 'cut' }, { serviceId: 'cut' }],
      ).lines;
      expect(lines.map((line) => line.abonement?.accountId)).toEqual(['a', 'b']);
    });
  });

  describe('reasons an abonement does not fit', () => {
    it.each([
      [
        'all visits reserved by other bookings',
        abonement({ counters: [counter({ balance: 2, reserved: 2 })] }),
        'anna',
        VISIT_DATE,
        AbonementUnusableReason.NO_FREE_VISITS,
      ],
      ['another price level', abonement(), 'boris', VISIT_DATE, AbonementUnusableReason.LEVEL],
      [
        'a freeze on the visit day',
        abonement({ freezes: [{ startDate: '2026-12-05', endDate: '2026-12-12' }] }),
        'anna',
        VISIT_DATE,
        AbonementUnusableReason.FROZEN,
      ],
      ['the visit after the last day', abonement(), 'anna', '2027-02-01', AbonementUnusableReason.ENDS_BEFORE],
      [
        'a not started term ending before the visit',
        abonement({ validUntil: null, lastDay: '2026-12-09' }),
        'anna',
        VISIT_DATE,
        AbonementUnusableReason.ENDS_BEFORE,
      ],
    ])('%s', (_name, entry, staffId, date, reason) => {
      const [line] = quote([entry], [{ serviceId: 'cut', staffId }], { date }).lines;
      expect(line.abonement).toBeNull();
      expect(line.abonementOptions[0]).toMatchObject({ usable: false, reason });
    });

    it('the freeze edge days are frozen, the next day is not', () => {
      const entry = abonement({ freezes: [{ startDate: '2026-12-01', endDate: '2026-12-09' }] });
      const frozen = quote([entry], [{ serviceId: 'cut' }], { date: '2026-12-09' }).lines[0];
      expect(frozen.abonementOptions[0]).toMatchObject({
        reason: AbonementUnusableReason.FROZEN,
        frozenUntil: '2026-12-09',
      });
      expect(quote([entry], [{ serviceId: 'cut' }], { date: '2026-12-10' }).lines[0].abonement).not.toBeNull();
    });

    it('LEVEL names the levels of the abonement', () => {
      const [line] = quote([abonement()], [{ serviceId: 'cut', staffId: 'boris' }]).lines;
      expect(line.abonementOptions[0].levelNames).toEqual(['Базовый']);
      const senior = quote([abonement({ levelIds: ['senior'] })], [{ serviceId: 'cut', staffId: 'boris' }]).lines[0];
      expect(senior.abonement).not.toBeNull();
      expect(senior.listPrice).toBe(8000);
      expect(senior.discountTotal).toBe(8000);
    });

    it('no level of this location in the template: all its staff', () => {
      const entry = abonement({ levelIds: ['level-of-another-location'] });
      const [line] = quote([entry], [{ serviceId: 'cut', staffId: 'boris' }]).lines;
      expect(line.abonement).not.toBeNull();
    });

    it('the last day itself is valid', () => {
      const [line] = quote([abonement()], [{ serviceId: 'cut' }], { date: '2027-01-31' }).lines;
      expect(line.abonement).not.toBeNull();
    });
  });

  describe('ACCOUNT', () => {
    it('takes the named abonement over the AUTO order', () => {
      const [line] = quote(
        [abonement({ accountId: 'early', lastDay: '2027-01-01' }), abonement({ accountId: 'picked' })],
        [{ serviceId: 'cut' }],
        { choice: { 0: { mode: AbonementChoiceMode.ACCOUNT, accountId: 'picked' } } },
      ).lines;
      expect(line.abonement?.accountId).toBe('picked');
      expect(line.abonementChoice).toBe(AbonementChoiceMode.ACCOUNT);
    });

    it('drops a custom price', () => {
      const [line] = quote([abonement()], [{ serviceId: 'cut', customPrice: 3000 }], {
        choice: { 0: { mode: AbonementChoiceMode.ACCOUNT, accountId: 'account-1' } },
      }).lines;
      expect(line.abonement).not.toBeNull();
      expect(line.customPrice).toBeNull();
    });

    it('is rejected with the reason when it does not fit, or NOT_COVERED', () => {
      const frozen = abonement({ freezes: [{ startDate: VISIT_DATE, endDate: VISIT_DATE }] });
      const [line] = quote([frozen], [{ serviceId: 'cut' }], {
        choice: { 0: { mode: AbonementChoiceMode.ACCOUNT, accountId: 'account-1' } },
      }).lines;
      expect(line.abonement).toBeNull();
      expect(line.abonementRejected).toEqual({
        accountId: 'account-1',
        reason: AbonementUnusableReason.FROZEN,
      });
      const [other] = quote([abonement()], [{ serviceId: 'wash' }], {
        choice: { 0: { mode: AbonementChoiceMode.ACCOUNT, accountId: 'account-1' } },
      }).lines;
      expect(other.abonementRejected).toEqual({
        accountId: 'account-1',
        reason: AbonementUnusableReason.NOT_COVERED,
      });
    });

    it('a stored pick that no longer fits falls back to AUTO (fallbackToAuto)', () => {
      const [line] = quote(
        [
          abonement({ accountId: 'gone', counters: [counter({ counterId: 'g', balance: 0 })] }),
          abonement({ accountId: 'other', counters: [counter({ counterId: 'o' })] }),
        ],
        [{ serviceId: 'cut' }],
        {
          choice: {
            0: { mode: AbonementChoiceMode.ACCOUNT, accountId: 'gone', fallbackToAuto: true },
          },
        },
      ).lines;
      expect(line.abonementRejected).toBeNull();
      expect(line.abonement?.accountId).toBe('other');
      expect(line.abonementChoice).toBe(AbonementChoiceMode.AUTO);
    });
  });

  describe('bundles', () => {
    it('a SUM bundle: only the composition item goes by the abonement', () => {
      const lines = quote([abonement()], [{ serviceId: 'cut' }, { serviceId: 'color' }], {
        bundleId: 'sum-bundle',
      }).lines;
      expect(lines[0].abonement).not.toBeNull();
      expect(lines[0].chargedPrice).toBe(0);
      expect(lines[1].abonement).toBeNull();
      expect(lines[1].chargedPrice).toBeGreaterThan(0);
    });

    it('a FIXED bundle never goes by an abonement and offers none', () => {
      const result = quote([abonement()], [{ serviceId: 'cut' }, { serviceId: 'color' }], {
        bundleId: 'fixed-bundle',
      });
      expect(result.lines.every((line) => line.abonement === null)).toBe(true);
      expect(result.lines[0].abonementOptions).toEqual([]);
      expect(result.total).toBeGreaterThan(0);
    });

    it('a FIXED bundle rejects an ACCOUNT pick as NOT_COVERED', () => {
      const [line] = quote([abonement()], [{ serviceId: 'cut' }, { serviceId: 'color' }], {
        bundleId: 'fixed-bundle',
        choice: { 0: { mode: AbonementChoiceMode.ACCOUNT, accountId: 'account-1' } },
      }).lines;
      expect(line.abonementRejected).toEqual({
        accountId: 'account-1',
        reason: AbonementUnusableReason.NOT_COVERED,
      });
    });
  });

  describe('a company booking (clientShare)', () => {
    it('only the contact line goes by the abonement, the guest line pays with NOT_CLIENT_SHARE', () => {
      const lines = quote(
        [abonement()],
        [
          { serviceId: 'cut', clientShare: false },
          { serviceId: 'cut' },
        ],
      ).lines;
      expect(lines[0].abonement).toBeNull();
      expect(lines[0].abonementOptions).toEqual([
        expect.objectContaining({
          accountId: 'account-1',
          usable: false,
          reason: AbonementUnusableReason.NOT_CLIENT_SHARE,
          remaining: 10,
        }),
      ]);
      expect(lines[1].abonement).toMatchObject({ accountId: 'account-1', remaining: 9 });
      expect(lines[1].total).toBe(0);
    });

    it('an ACCOUNT pick on a guest line is rejected with NOT_CLIENT_SHARE', () => {
      const [line] = quote([abonement()], [{ serviceId: 'cut', clientShare: false }], {
        choice: { 0: { mode: AbonementChoiceMode.ACCOUNT, accountId: 'account-1' } },
      }).lines;
      expect(line.abonement).toBeNull();
      expect(line.abonementRejected).toEqual({
        accountId: 'account-1',
        reason: AbonementUnusableReason.NOT_CLIENT_SHARE,
      });
    });

    it('a stored ACCOUNT pick on a guest line falls back to AUTO and stays at its price', () => {
      const [line] = quote([abonement()], [{ serviceId: 'cut', clientShare: false }], {
        choice: {
          0: { mode: AbonementChoiceMode.ACCOUNT, accountId: 'account-1', fallbackToAuto: true },
        },
      }).lines;
      expect(line.abonement).toBeNull();
      expect(line.abonementRejected).toBeNull();
      expect(line.abonementChoice).toBe(AbonementChoiceMode.AUTO);
    });
  });

  it('no abonements: lines carry no abonement and no options', () => {
    const [line] = quote([], [{ serviceId: 'cut' }]).lines;
    expect(line.abonement).toBeNull();
    expect(line.abonementOptions).toEqual([]);
    expect(line.abonementChoice).toBe(AbonementChoiceMode.AUTO);
  });
});
