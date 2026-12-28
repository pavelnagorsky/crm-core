import { AiAddonPaymentKind, BillingPeriod, Prisma } from '@prisma/client';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AiAddonTerms } from '../interfaces/ai-addon-terms.interface.js';
import {
  AI_PACKS,
  aiAddon,
  aiMonth,
  aiTerms,
} from '../testing/ai-addon.fixtures.js';
import { minsk, paidSubscription } from '../testing/payment.fixtures.js';
import { AiPackQuoteCalculator } from './ai-pack-quote.calculator.js';

const { MONTH, YEAR } = BillingPeriod;
const NOW = new Date('2027-01-20T10:00:00+03:00');
const year = Array.from({ length: 12 }, (_, i) => {
  const day = (n: number) =>
    `${2026 + Math.floor((n + 10) / 12)}-${String(((n + 10) % 12) + 1).padStart(2, '0')}-10`;
  return aiMonth(day(i), day(i + 1), { period: YEAR });
});

const quote = (
  terms: Partial<AiAddonTerms>,
  dialogs: number,
  billingPeriod: BillingPeriod = MONTH,
  now = NOW,
) =>
  AiPackQuoteCalculator.quote(
    aiTerms(terms),
    AI_PACKS,
    { dialogs, billingPeriod },
    now,
  );

describe('AiPackQuoteCalculator', () => {
  describe('new months', () => {
    it.each([
      [150, MONTH, '29.00', '2027-02-20'],
      [500, YEAR, '690.00', '2028-01-20'],
    ])('%i for a %s', (dialogs, period, amount, endsOn) => {
      const result = quote({}, dialogs, period);
      expect(result).toMatchObject({
        kind: AiAddonPaymentKind.PERIOD,
        billingPeriod: period,
        periodStart: minsk('2027-01-20'),
        periodEnd: minsk(endsOn),
        monthIds: [],
        validUntil: null,
        planEndsAt: null,
      });
      expect(result.price.amount.toFixed(2)).toBe(amount);
    });

    it('the same or a smaller pack goes after the paid months', () => {
      const months = [
        aiMonth('2027-01-10', '2027-02-10', { dialogs: 500 }),
      ];
      for (const dialogs of [500, 150])
        expect(quote({ months }, dialogs)).toMatchObject({
          kind: AiAddonPaymentKind.PERIOD,
          dialogs,
          periodStart: minsk('2027-02-10'),
        });
    });

    it('tells when the plan ends before', () => {
      const accessEndsAt = minsk('2027-02-01');
      const subscription = paidSubscription({ accessEndsAt });
      expect(quote({ subscription }, 150).planEndsAt).toEqual(accessEndsAt);
    });
  });

  describe('a bigger pack', () => {
    it('the whole difference for the month that goes on, its dates stay', () => {
      const result = quote(
        { months: [aiMonth('2027-01-10', '2027-02-10')] },
        500,
        YEAR,
      );
      expect(result).toMatchObject({
        kind: AiAddonPaymentKind.UPGRADE,
        billingPeriod: null,
        monthIds: ['month-2027-01-10'],
        validUntil: minsk('2027-02-10'),
        periodStart: minsk('2027-01-10'),
        periodEnd: minsk('2027-02-10'),
      });
      expect(result.price.amount.toFixed(2)).toBe('40.00');
    });

    it.each([
      ['all of a year', minsk('2026-11-15'), 12, '400.00'],
      ['the rest of a year', NOW, 10, '333.33'],
      ['its last month', minsk('2027-10-20'), 1, '33.33'],
    ])('%s', (_, now, count, amount) => {
      const result = quote({ months: year }, 500, MONTH, now);
      expect(result.monthIds).toHaveLength(count);
      expect(result.price.amount.toFixed(2)).toBe(amount);
    });

    it('months paid ahead are counted, the ones with the pack already are not', () => {
      const months = [
        aiMonth('2027-01-10', '2027-02-10'),
        aiMonth('2027-02-10', '2027-03-10', { dialogs: 500 }),
        aiMonth('2027-03-10', '2027-04-10'),
      ];
      const result = quote({ months }, 500);
      expect(result.monthIds).toEqual(['month-2027-01-10', 'month-2027-03-10']);
      expect(result.price.amount.toFixed(2)).toBe('80.00');
    });

    it('during the grace days it is a new month', () => {
      const months = [aiMonth('2026-12-18', '2027-01-18')];
      expect(quote({ months }, 500)).toMatchObject({
        kind: AiAddonPaymentKind.PERIOD,
        periodStart: minsk('2027-01-18'),
      });
    });
  });

  describe('not for sale', () => {
    const notAvailable = expect.objectContaining({
      errorCode: ErrorCode.AI_PACK_NOT_AVAILABLE.code,
    });

    it.each([
      ['an unknown pack', {}, 300, MONTH],
      [
        'a country without prices',
        { subscription: paidSubscription({ countryCode: 'RU' }) },
        150,
        MONTH,
      ],
      [
        'an own pack for a year',
        {
          addon: aiAddon({
            customDialogs: 1000,
            customPrice: new Prisma.Decimal(99),
          }),
        },
        1000,
        YEAR,
      ],
    ])('%s', (_, terms, dialogs, period) => {
      expect(() => quote(terms, dialogs, period)).toThrow(notAvailable);
    });

    it('an own pack is sold by the month', () => {
      const addon = aiAddon({
        customDialogs: 1000,
        customPrice: new Prisma.Decimal(99),
      });
      expect(quote({ addon }, 1000).price.amount.toFixed(2)).toBe('99.00');
    });
  });
});
