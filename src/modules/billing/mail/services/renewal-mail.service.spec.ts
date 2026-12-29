import { Prisma, SubscriptionNoticeKind } from '@prisma/client';
import { BillingEmail } from '../../interfaces/billing-email.type.js';
import { subscription } from '../../testing/subscription.fixtures.js';
import { RenewalMailService } from './renewal-mail.service.js';

const CHARGE = new Date('2027-02-11T07:00:00Z');
const RETRY = new Date('2027-02-12T07:00:00Z');
const Kind = SubscriptionNoticeKind;
const ANNA = { email: 'anna@example.test', firstName: 'Анна' };
const FORMER = { email: 'former@example.test', firstName: 'Олег' };

function setup(consent: object | null = {}) {
  return new RenewalMailService(
    {
      owners: async () => [ANNA],
      people: async (ids: string[]) =>
        ids.map((id) => (id === 'anna' ? ANNA : FORMER)),
      build: (to: { email: string }[], data: object, create: Function) =>
        to.map(({ email }) => create(email, data)),
    } as never,
    { ofPayment: () => 'https://klendo.by/billing' } as never,
    { findName: async () => 'Лето' } as never,
    {
      findWorking: async () =>
        consent && {
          billingPeriod: 'MONTH',
          addonDialogs: null,
          currency: 'BYN',
          amount: new Prisma.Decimal(59),
          announcedAmount: new Prisma.Decimal(55),
          newAmount: new Prisma.Decimal(69),
          nextChargeAt: RETRY,
          ...consent,
        },
    } as never,
    { findWorking: async () => ({ brand: 'visa', last4: '4242' }) } as never,
  );
}
const data = (emails: BillingEmail[]) =>
  emails.map((email) => ({ to: email.toEmail().to, ...email.toEmail().data }));

describe('RenewalMailService', () => {
  it.each([
    [
      Kind.RENEWAL_UPCOMING,
      { variant: undefined, amount: '55.00 BYN', chargeAt: CHARGE },
    ],
    [
      Kind.RENEWAL_PRICE_CHANGED,
      { variant: 'PRICE', amount: '69.00 BYN', chargeAt: CHARGE },
    ],
    [Kind.RENEWAL_FAILED, { variant: 'FAILED', retryAt: RETRY }],
    [Kind.AI_RENEWAL_UPCOMING, { variant: 'AI', planName: null }],
    [Kind.AI_RENEWAL_FAILED, { variant: 'AI_FAILED' }],
    [Kind.AI_RENEWAL_PRICE_CHANGED, { variant: 'AI_PRICE' }],
  ] as const)('%s', async (kind, expected) => {
    const [email] = data(await setup().notice(subscription(), kind, CHARGE));
    expect(email).toMatchObject({ card: 'Visa •• 4242', ...expected });
  });

  it.each([
    [Kind.RENEWAL_INVOICED, 'INVOICE'],
    [Kind.AI_RENEWAL_INVOICED, 'AI_INVOICE'],
  ] as const)('%s promises no charge', async (kind, variant) => {
    const [email] = data(await setup().notice(subscription(), kind, CHARGE));
    expect(email).toMatchObject({ variant });
    expect(email).not.toHaveProperty('chargeAt');
  });

  it.each([
    [Kind.RENEWAL_UNKNOWN, 'UNKNOWN'],
    [Kind.AI_RENEWAL_UNKNOWN, 'AI_UNKNOWN'],
  ] as const)(
    '%s promises neither a charge nor a retry',
    async (kind, variant) => {
      const [email] = data(await setup().notice(subscription(), kind, CHARGE));
      expect(email).toMatchObject({ variant, card: 'Visa •• 4242' });
      expect(email).not.toHaveProperty('chargeAt');
      expect(email).not.toHaveProperty('retryAt');
    },
  );

  it('switched off meanwhile: nothing', async () => {
    expect(
      await setup(null).notice(subscription(), Kind.RENEWAL_FAILED, CHARGE),
    ).toEqual([]);
  });

  describe('stopped', () => {
    const stopped = async (reason: string, cardUserId: string) =>
      data(
        await setup().stopped(subscription(), {
          subscriptionId: 'sub-1',
          purposes: ['PLAN', 'AI_CLIENT_BOOKING'],
          reason,
          cardUserId,
        } as never),
      );

    it('one letter to an owner whose card it was', async () => {
      expect(await stopped('ADMIN', 'anna')).toMatchObject([
        {
          to: ANNA.email,
          variant: 'STOPPED',
          title: 'Подписка, ИИ для клиентов',
          stopReason: 'ADMIN',
        },
      ]);
    });

    it('another one to the former owner, with nothing to open', async () => {
      expect(await stopped('OWNER_CHANGED', 'former')).toMatchObject([
        { to: ANNA.email, variant: 'STOPPED' },
        { to: FORMER.email, variant: 'CARD_FORGOTTEN', actionLink: '' },
      ]);
    });

    it('of a deleted business only whoever gave the card hears', async () => {
      expect(await stopped('BRAND_DELETED', 'anna')).toMatchObject([
        { to: ANNA.email, variant: 'CARD_FORGOTTEN' },
      ]);
    });
  });
});
