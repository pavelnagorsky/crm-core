import { SubscriptionNoticeKind } from '@prisma/client';
import { aiAddon, aiMonth, aiTerms } from '../testing/ai-addon.fixtures.js';
import { minsk } from '../testing/payment.fixtures.js';
import { AiNoticeCalculator } from './ai-notice.calculator.js';

const { AI_PERIOD_ENDING, AI_TRIAL_ENDING } = SubscriptionNoticeKind;
const trial = aiAddon({ trialEndsAt: minsk('2027-01-10') });
const month = aiMonth('2026-12-10', '2027-01-10');
const at = (day: string) => new Date(`${day}T12:00:00+03:00`);

describe('AiNoticeCalculator', () => {
  it.each([
    ['2027-01-06', null],
    ['2027-01-07', 3],
    ['2027-01-08', 3],
    ['2027-01-09', 1],
    ['2027-01-10', null],
  ])('on %s: %s days before', (day, daysBefore) => {
    const expected = (kind: SubscriptionNoticeKind) =>
      daysBefore && { kind, anchorAt: minsk('2027-01-10'), daysBefore };
    expect(AiNoticeCalculator.due(aiTerms({ addon: trial }), at(day))).toEqual(
      expected(AI_TRIAL_ENDING),
    );
    expect(
      AiNoticeCalculator.due(aiTerms({ months: [month] }), at(day)),
    ).toEqual(expected(AI_PERIOD_ENDING));
  });

  it.each([
    [
      'paid months follow the trial',
      { addon: trial, months: [aiMonth('2027-01-10', '2027-02-10')] },
    ],
    [
      'the next month is paid',
      { months: [month, aiMonth('2027-01-10', '2027-02-10')] },
    ],
    ['the business is closed', { months: [month], isClosed: true }],
    [
      'the AI is switched off',
      { months: [month], addon: aiAddon({ disabledAt: minsk('2027-01-01') }) },
    ],
  ])('nothing to tell: %s', (_, terms) => {
    expect(AiNoticeCalculator.due(aiTerms(terms), at('2027-01-09'))).toBeNull();
  });
});
