import { Prisma } from '@prisma/client';
import { RenewalOffer } from '../interfaces/renewal-offer.interface.js';
import { RenewalQuestion } from '../interfaces/renewal-question.interface.js';
import { RenewalPlanner } from './renewal.planner.js';

const TZ = 'Europe/Minsk';
/** The paid month ends with 11 February, the card is charged on that day at 10:00. */
const END = new Date('2027-02-11T21:00:00Z');
const CHARGE = new Date('2027-02-11T07:00:00Z');
const money = (amount: string) => new Prisma.Decimal(amount);
const at = (iso: string) => new Date(iso);

const offer = (over: Partial<RenewalOffer> = {}): RenewalOffer => ({
  purpose: 'PLAN',
  planId: 'team',
  planName: 'Команда',
  addonDialogs: null,
  billingPeriod: 'MONTH',
  price: { countryCode: 'BY', currency: 'BYN', amount: money('59') },
  hasOwnPrice: false,
  periodEnd: END,
  graceEndsAt: at('2027-02-14T21:00:00Z'),
  problem: null,
  ...over,
});
const consent = (over: object = {}) =>
  ({
    planId: 'team',
    addonDialogs: null,
    billingPeriod: 'MONTH',
    amount: money('59'),
    currency: 'BYN',
    announcedFor: null,
    announcedAmount: null,
    announcedAt: null,
    announcedChargeAt: null,
    newAmount: null,
    newAmountNoticedAt: null,
    ...over,
  }) as RenewalQuestion['consent'];
const told = {
  announcedFor: END,
  announcedAmount: money('59'),
  announcedAt: at('2027-02-08T07:15:00Z'),
  announcedChargeAt: CHARGE,
};
const step = (now: string, over: Partial<RenewalQuestion> = {}) =>
  RenewalPlanner.step({
    consent: consent(),
    offer: offer(),
    attempts: [],
    canCharge: true,
    isHeld: false,
    isInvoiced: false,
    isLost: false,
    timezone: TZ,
    now: at(now),
    ...over,
  });
const attempt = (status: string, retryAt: Date | null, state = 'DECLINED') =>
  ({
    retryAt,
    payment: { status, operations: [{ state }] },
  }) as RenewalQuestion['attempts'][number];

describe('RenewalPlanner', () => {
  it.each([
    ['2027-02-08T06:59:00Z', false],
    ['2027-02-08T07:00:00Z', true],
  ])('tells the owners three days before: %s', (now, announces) => {
    expect(step(now)).toMatchObject({
      announces,
      charges: false,
      nextChargeAt: CHARGE,
      problem: null,
    });
  });

  it('a year: two letters, 14 and 3 days before', () => {
    const year = (over = {}) => ({
      offer: offer({ billingPeriod: 'YEAR' }),
      consent: consent({ billingPeriod: 'YEAR', ...over }),
    });
    expect(step('2027-01-28T07:00:00Z', year()).announces).toBe(true);
    const first = year({ ...told, announcedAt: at('2027-01-28T07:15:00Z') });
    expect(step('2027-02-01T07:00:00Z', first).announces).toBe(false);
    expect(step('2027-02-08T07:00:00Z', first).announces).toBe(true);
    expect(step('2027-02-08T07:30:00Z', year(told)).announces).toBe(false);
  });

  it('charges at the moment it has told about, not sooner and not while something is going on', () => {
    const known = { consent: consent(told) };
    expect(step('2027-02-11T06:59:00Z', known).charges).toBe(false);
    expect(step('2027-02-11T07:00:00Z', known).charges).toBe(true);
    expect(
      step('2027-02-11T07:00:00Z', { ...known, isHeld: true }).charges,
    ).toBe(false);
  });

  it('waits for the payment by the invoice and takes back what it has told about', () => {
    const invoiced = { isHeld: true, isInvoiced: true };
    expect(step('2027-02-08T06:59:00Z', invoiced)).toMatchObject({
      forgetsTelling: true,
      announcesWaiting: false,
    });
    expect(
      step('2027-02-11T08:00:00Z', { ...invoiced, consent: consent(told) }),
    ).toMatchObject({
      forgetsTelling: true,
      announcesWaiting: true,
      announces: false,
      charges: false,
      nextChargeAt: CHARGE,
    });
    // After a refusal the owners know what goes on.
    expect(
      step('2027-02-12T08:00:00Z', {
        ...invoiced,
        consent: consent(told),
        attempts: [attempt('FAILED', at('2027-02-12T07:00:00Z'))],
      }),
    ).toMatchObject({ forgetsTelling: false, charges: false });
  });

  it('nobody knows how the last charge ended: promises nothing to a new consent', () => {
    const lost = { isHeld: true, isLost: true };
    expect(step('2027-02-12T08:00:00Z', lost)).toMatchObject({
      announces: false,
      announcesWaiting: false,
      charges: false,
      nextChargeAt: CHARGE,
      problem: null,
    });
    expect(step('2027-02-12T08:00:00Z')).toMatchObject({
      announces: true,
      nextChargeAt: at('2027-02-13T08:00:00Z'),
    });
  });

  it('no more tries: a refusal and an unknown end are not the same', () => {
    const problemOf = (state: string, over: Partial<RenewalQuestion> = {}) =>
      step('2027-02-13T08:00:00Z', {
        attempts: [attempt('EXPIRED', null, state)],
        ...over,
      }).problem;
    expect(problemOf('EXPIRED', { isHeld: true, isLost: true })).toBe(
      'CHARGE_UNKNOWN',
    );
    // We do not ask any more, and it is still not known.
    expect(problemOf('EXPIRED')).toBe('CHARGE_UNKNOWN');
    // The access has closed meanwhile.
    const closed = { offer: offer({ problem: 'CLOSED' }) };
    expect(problemOf('EXPIRED', closed)).toBe('CHARGE_UNKNOWN');
    // The money has come and is held for a decision.
    expect(problemOf('SUCCEEDED', { isHeld: true })).toBe('CHARGE_UNKNOWN');
    expect(problemOf('SUCCEEDED')).toBe('CHARGE_FAILED');
    // The refusal came late.
    expect(problemOf('DECLINED')).toBe('CHARGE_FAILED');
  });

  it('nobody was told: a day is left to change one’s mind', () => {
    expect(step('2027-02-11T12:00:00Z')).toMatchObject({
      announces: true,
      charges: false,
      nextChargeAt: at('2027-02-12T12:00:00Z'),
    });
  });

  it('there is no day left before the access closes: the owner pays by themselves', () => {
    expect(step('2027-02-13T22:00:00Z').problem).toBe('CLOSED');
  });

  it.each([
    ['nothing to go on with', { offer: null }, 'TERMS_CHANGED'],
    [
      'the plan is not sold',
      { offer: offer({ problem: 'NOT_SOLD' }) },
      'NOT_SOLD',
    ],
    ['another plan', { offer: offer({ planId: 'network' }) }, 'TERMS_CHANGED'],
    [
      'another currency',
      {
        offer: offer({
          price: { countryCode: 'PL', currency: 'PLN', amount: money('59') },
        }),
      },
      'TERMS_CHANGED',
    ],
    [
      'the price agreed by hand has grown',
      {
        offer: offer({ hasOwnPrice: true }),
        consent: consent({ amount: money('50') }),
      },
      'TERMS_CHANGED',
    ],
    ['nobody serves the card', { canCharge: false }, 'PROVIDER'],
    [
      'the tries are over',
      { attempts: [attempt('FAILED', null)] },
      'CHARGE_FAILED',
    ],
    [
      'the next try is after the access closes',
      { attempts: [attempt('FAILED', at('2027-02-14T21:00:00Z'))] },
      'CHARGE_FAILED',
    ],
  ] as [string, Partial<RenewalQuestion>, string][])(
    'does not charge: %s',
    (_, over, problem) => {
      expect(step('2027-02-11T08:00:00Z', over)).toMatchObject({
        problem,
        charges: false,
        announces: false,
        nextChargeAt: null,
      });
    },
  );

  it('tries again when it is time', () => {
    const retryAt = at('2027-02-12T07:00:00Z');
    const over = {
      consent: consent(told),
      attempts: [attempt('FAILED', retryAt)],
    };
    expect(step('2027-02-12T06:00:00Z', over)).toMatchObject({
      charges: false,
      nextChargeAt: retryAt,
    });
    expect(step('2027-02-12T07:00:00Z', over).charges).toBe(true);
  });

  it('waits while a charge is going on', () => {
    expect(
      step('2027-02-11T07:15:00Z', {
        consent: consent(told),
        attempts: [attempt('PENDING', null)],
      }),
    ).toMatchObject({ charges: false, nextChargeAt: null, problem: null });
  });

  describe('the price', () => {
    const dearer = offer({
      price: { countryCode: 'BY', currency: 'BYN', amount: money('69') },
    });

    it('has grown less than 14 days before: the old one now, the new one a month later', () => {
      const result = step('2027-02-08T07:00:00Z', { offer: dearer });
      expect(result.amount?.toFixed(2)).toBe('59.00');
      expect(result.prices.newAmount?.toString()).toBe('69');
      // The day is what the letter names: 11 March in Minsk.
      expect(result.priceNoticeFrom).toEqual(at('2027-03-10T21:00:00Z'));
    });

    it('was told about 14 days before: the new one', () => {
      const result = step('2027-02-11T07:00:00Z', {
        offer: dearer,
        consent: consent({
          newAmount: money('69'),
          newAmountNoticedAt: at('2027-01-20T07:00:00Z'),
        }),
      });
      expect(result.amount?.toFixed(2)).toBe('69.00');
      expect(result.priceNoticeFrom).toBeNull();
    });

    it('never more than the letter said, less when it has fallen', () => {
      const known = { ...told, amount: money('80') };
      const cheaper = offer({
        price: { countryCode: 'BY', currency: 'BYN', amount: money('49') },
      });
      const amount = (question: Partial<RenewalQuestion>) =>
        step('2027-02-11T07:00:00Z', question).amount?.toFixed(2);
      expect(amount({ consent: consent(known), offer: dearer })).toBe('59.00');
      expect(amount({ consent: consent(known), offer: cheaper })).toBe('49.00');
    });
  });
});
