import { PaymentRefundAccess, Prisma } from '@prisma/client';
import { AiAddonMonth } from '../../../interfaces/ai-addon-month.interface.js';
import { minsk, TZ } from '../../../testing/subscription.fixtures.js';
import { AiRefundCalculator } from './ai-refund.calculator.js';

const { MONTH_END, REMOVE, KEEP } = PaymentRefundAccess;

const month = (
  id: string,
  paymentId: string | null,
  startsOn: string,
  endsOn: string,
  overrides: Partial<AiAddonMonth> = {},
) =>
  ({
    id,
    paymentId,
    startsAt: minsk(startsOn),
    endsAt: minsk(endsOn),
    dialogs: 150,
    giftedDays: 0,
    monthlyPrice: new Prisma.Decimal('20'),
    ...overrides,
  }) as AiAddonMonth;

const MONTHS = [
  month('1', 'a', '2027-01-10', '2027-02-10'),
  month('2', 'a', '2027-02-10', '2027-03-10'),
  month('3', 'a', '2027-03-10', '2027-04-15', { giftedDays: 5 }),
  month('4', 'b', '2027-04-15', '2027-05-15'),
];
const PAYMENT = { id: 'a', amount: new Prisma.Decimal('50') };

const dates = (months: AiAddonMonth[]) =>
  months.map(({ id, startsAt, endsAt }) => [id, startsAt, endsAt]);

describe('a refund of the AI', () => {
  it('counts the months that have begun by the day of the letter', () => {
    const started = (letter: string) =>
      AiRefundCalculator.startedMonths(MONTHS, PAYMENT, minsk(letter))?.length;
    expect(started('2027-01-09')).toBe(0);
    expect(started('2027-02-09')).toBe(1);
    expect(started('2027-02-10')).toBe(2);
  });

  it('of a payment without months is counted by hand', () => {
    expect(
      AiRefundCalculator.startedMonths([], PAYMENT, minsk('2027-01-10')),
    ).toBeNull();
  });

  it('a month without a price costs its share of the payment', () => {
    const [first] = AiRefundCalculator.startedMonths(
      MONTHS.map((item) => ({ ...item, monthlyPrice: null })),
      PAYMENT,
      minsk('2027-01-10'),
    )!;
    expect(first.price.toFixed(2)).toBe('16.67');
  });

  it('the given days stay and go to the end', () => {
    const now = minsk('2027-01-20');
    const left = AiRefundCalculator.cut(MONTHS, 'a', MONTH_END, now, now, TZ);
    expect(dates(left)).toEqual([
      ['1', minsk('2027-01-10'), minsk('2027-02-10')],
      ['4', minsk('2027-02-10'), minsk('2027-03-17')],
    ]);
    expect(left.at(-1)!.giftedDays).toBe(5);
  });

  it('removed: the next months start today', () => {
    const now = minsk('2027-01-20');
    const left = AiRefundCalculator.cut(MONTHS, 'a', REMOVE, now, now, TZ);
    expect(dates(left)).toEqual([
      ['4', minsk('2027-01-20'), minsk('2027-02-24')],
    ]);
  });

  describe('a bigger pack', () => {
    const now = minsk('2027-02-20');
    const upgraded = [
      { id: '2', dialogs: 100, amount: '3.00' },
      { id: '3', dialogs: 100, amount: '10.00' },
    ];

    it('the started months keep it, the rest get the former size', () => {
      const started = AiRefundCalculator.startedUpgrades(MONTHS, upgraded, now);
      expect(started.map(({ price }) => price.toFixed(2))).toEqual(['3.00']);
      const changed = (access: PaymentRefundAccess) =>
        AiRefundCalculator.downgraded(MONTHS, upgraded, access, now, now).map(
          ({ month: { id }, dialogs }) => [id, dialogs],
        );
      expect(changed(MONTH_END)).toEqual([['3', 100]]);
      expect(changed(REMOVE)).toEqual([
        ['2', 100],
        ['3', 100],
      ]);
      expect(changed(KEEP)).toEqual([]);
    });
  });
});
