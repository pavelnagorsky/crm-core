import { aiAddon, aiMonth, aiTerms } from '../testing/ai-addon.fixtures.js';
import { minsk } from '../testing/payment.fixtures.js';
import { AiAddonTermCalculator } from './ai-addon-term.calculator.js';

const TZ = 'Europe/Minsk';
const at = (value: string) => new Date(`${value}:00+03:00`);

describe('AiAddonTermCalculator', () => {
  describe('nextStart', () => {
    const trial = (endsOn: string) =>
      aiAddon({
        trialEndsAt: minsk(endsOn),
        trialStartedAt: minsk('2026-12-20'),
      });
    const spent = aiAddon({ trialEndsAt: at('2027-01-05T14:00') });
    const month = aiMonth('2026-12-10', '2027-01-10');

    it.each([
      [
        'nothing before: the day of the payment',
        {},
        '2027-01-05',
        '2027-01-05',
      ],
      [
        'a trial goes on: after it',
        { addon: trial('2027-01-12') },
        '2027-01-05',
        '2027-01-12',
      ],
      [
        'a trial is over: the day of the payment',
        { addon: trial('2027-01-02') },
        '2027-01-05',
        '2027-01-05',
      ],
      [
        'its dialogues ran out after the payment: the day they did',
        { addon: spent },
        '2027-01-03',
        '2027-01-05',
      ],
      [
        'a month goes on: after it',
        { months: [month] },
        '2027-01-05',
        '2027-01-10',
      ],
      [
        'grace days: from the end of the month',
        { months: [month] },
        '2027-01-12',
        '2027-01-10',
      ],
      [
        'grace days are over: the day of the payment',
        { months: [month] },
        '2027-01-13',
        '2027-01-13',
      ],
    ])('%s', (_, terms, paidOn, startsOn) => {
      const paidAt = at(`${paidOn}T10:00`);
      const now =
        at('2027-01-05T18:00') > paidAt ? at('2027-01-05T18:00') : paidAt;
      expect(
        AiAddonTermCalculator.nextStart(aiTerms(terms), paidAt, now),
      ).toEqual(minsk(startsOn));
    });
  });

  describe('months', () => {
    const ends = (
      start: string,
      count: number,
      months = [] as ReturnType<typeof aiMonth>[],
    ) =>
      AiAddonTermCalculator.months(
        minsk(start),
        count,
        aiTerms({ months }),
      ).map(({ endsAt }) => endsAt);

    it('January 31, February 28, March 31', () => {
      expect(ends('2027-01-31', 3)).toEqual([
        minsk('2027-02-28'),
        minsk('2027-03-31'),
        minsk('2027-04-30'),
      ]);
    });

    it('a chain paid by the month keeps its day', () => {
      expect(
        ends('2027-02-28', 2, [aiMonth('2027-01-31', '2027-02-28')]),
      ).toEqual([minsk('2027-03-31'), minsk('2027-04-30')]);
    });

    it('after given days the chain counts from their end', () => {
      expect(
        ends('2027-02-17', 2, [aiMonth('2027-01-10', '2027-02-17')]),
      ).toEqual([minsk('2027-03-17'), minsk('2027-04-17')]);
    });

    it('a year is twelve months in a row', () => {
      const months = AiAddonTermCalculator.months(
        minsk('2027-01-10'),
        12,
        aiTerms(),
      );
      expect(months).toHaveLength(12);
      expect(months.at(-1)!.endsAt).toEqual(minsk('2028-01-10'));
      months
        .slice(1)
        .forEach(({ startsAt }, index) =>
          expect(startsAt).toEqual(months[index].endsAt),
        );
    });
  });

  describe('startingToday', () => {
    const now = at('2027-01-05T14:00');

    it('months after the trial start at once, their length stays', () => {
      expect(
        AiAddonTermCalculator.startingToday(
          [
            aiMonth('2027-01-12', '2027-02-12'),
            aiMonth('2027-02-12', '2027-03-12'),
          ],
          now,
          TZ,
        ),
      ).toMatchObject([
        { startsAt: minsk('2027-01-05'), endsAt: minsk('2027-02-05') },
        { startsAt: minsk('2027-02-05'), endsAt: minsk('2027-03-05') },
      ]);
    });

    it('a month that goes on stays', () => {
      expect(
        AiAddonTermCalculator.startingToday(
          [aiMonth('2027-01-05', '2027-02-05')],
          now,
          TZ,
        ),
      ).toEqual([]);
    });
  });
});
