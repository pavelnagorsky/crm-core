import { aiAddon, aiMonth, aiTerms } from '../testing/ai-addon.fixtures.js';
import { minsk, paidSubscription } from '../testing/payment.fixtures.js';
import { RenewalTermCalculator } from './renewal-term.calculator.js';

const END = minsk('2027-02-12');
const GRACE_END = minsk('2027-02-15');
const BEFORE = minsk('2027-02-11');

describe('RenewalTermCalculator', () => {
  describe('plan', () => {
    const paid = { paidUntil: END, accessEndsAt: END };
    const term = (over: object = {}, now = BEFORE) =>
      RenewalTermCalculator.plan(
        paidSubscription({ ...paid, ...over }),
        3,
        now,
      );

    it('never paid: nothing to go on with', () => {
      expect(term({ paidUntil: null })).toBeNull();
    });

    it.each([
      ['paid', {}, BEFORE, null],
      ['the last grace day', {}, minsk('2027-02-14'), null],
      ['the grace days are over', {}, GRACE_END, 'CLOSED'],
      ['suspended', { suspendedAt: BEFORE }, BEFORE, 'CLOSED'],
    ])('%s', (_, over, now, problem) => {
      expect(term(over, now)).toEqual({
        periodEnd: END,
        graceEndsAt: GRACE_END,
        problem,
      });
    });
  });

  describe('ai', () => {
    const months = [aiMonth('2027-01-12', '2027-02-12')];
    const off = aiAddon({ disabledAt: BEFORE });
    const suspended = paidSubscription({
      accessEndsAt: minsk('2030-01-01'),
      suspendedAt: BEFORE,
    });

    it('no paid months: nothing to go on with', () => {
      expect(RenewalTermCalculator.ai(aiTerms(), BEFORE)).toBeNull();
    });

    it.each([
      ['paid', {}, BEFORE, null],
      ['the grace days are over', {}, GRACE_END, 'CLOSED'],
      ['the cabinet is closed', { isClosed: true }, BEFORE, 'CLOSED'],
      ['suspended', { subscription: suspended }, BEFORE, 'CLOSED'],
      ['the AI is switched off', { addon: off }, BEFORE, 'AI_OFF'],
      [
        'switched off in a closed cabinet',
        { addon: off, isClosed: true },
        BEFORE,
        'CLOSED',
      ],
    ])('%s', (_, over, now, problem) => {
      expect(
        RenewalTermCalculator.ai(aiTerms({ months, ...over }), now),
      ).toMatchObject({ periodEnd: END, problem });
    });
  });
});
