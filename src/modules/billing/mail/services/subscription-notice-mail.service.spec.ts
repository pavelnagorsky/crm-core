import {
  SubscriptionNoticeKind,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { EmailTemplate } from '../../../notifications/enums/email-template.enum.js';
import { BillingEmail } from '../../interfaces/billing-email.type.js';
import {
  minsk,
  payment,
  START,
  subscription,
} from '../../testing/subscription.fixtures.js';
import { BillingLinkService } from './billing-link.service.js';
import { BillingMailSender } from './billing-mail-sender.service.js';
import { SubscriptionNoticeMailService } from './subscription-notice-mail.service.js';

const NOW = minsk('2026-11-28');
const TRIAL_ENDING = {
  kind: SubscriptionNoticeKind.TRIAL_ENDING,
  anchorAt: minsk('2026-12-01'),
  daysBefore: 3,
};
const BILLING = 'https://klendo.by/app/brands/brand-1/billing';
const NEEDED_EMAIL = { needed: true } as unknown as BillingEmail;

function setup() {
  const accessService = {
    findOwnerIdsByBrands: vi
      .fn()
      .mockResolvedValue(new Map([['brand-1', ['owner-1']]])),
  };
  const users = {
    findVerifiedContacts: vi
      .fn()
      .mockResolvedValue([{ email: 'anna@example.test', firstName: 'Анна' }]),
  };
  const links = new BillingLinkService({
    get: () => ({ domain: 'https://klendo.by' }),
  } as never);
  const usage = {
    usage: vi.fn().mockResolvedValue({ staff: 7, locations: 2 }),
    suggestedPlan: vi.fn().mockResolvedValue(null),
  };
  const settings = {
    get: vi.fn().mockResolvedValue({
      enforcementEnabled: false,
      graceDays: 3,
      defaultCountryCode: 'BY',
    }),
  };
  const plans = { findAllCached: vi.fn().mockResolvedValue([START]) };
  const payments = { findPendingByBrand: vi.fn().mockResolvedValue(null) };
  const customPlanMail = { needed: vi.fn().mockResolvedValue([NEEDED_EMAIL]) };
  const renewals = { findWorking: vi.fn().mockResolvedValue(null) };
  const renewalMail = { notice: vi.fn().mockResolvedValue([]) };
  const service = new SubscriptionNoticeMailService(
    new BillingMailSender(
      accessService as never,
      users as never,
      {
        getOrThrow: () => ({ supportEmail: 'support@klendo.example' }),
      } as never,
    ),
    links,
    { findName: vi.fn().mockResolvedValue('Лето') } as never,
    usage as never,
    settings as never,
    plans as never,
    payments as never,
    customPlanMail as never,
    renewals as never,
    renewalMail as never,
  );
  return { service, usage, payments, customPlanMail, renewals, renewalMail };
}

/** The owner email of the notice, as the renderer gets it. */
function ownerEmail(emails: BillingEmail[]) {
  const [email] = emails;
  expect(email.emailTemplate).toBe(EmailTemplate.SUBSCRIPTION_TRIAL_ENDING);
  return email.toEmail().data;
}

describe('SubscriptionNoticeMailService', () => {
  describe('trial ending', () => {
    it('no standard plan fits: DISCUSS leaves a «Сеть» request and tells the platform', async () => {
      const ctx = setup();
      const sub = subscription();

      const emails = await ctx.service.build(sub, TRIAL_ENDING, NOW);

      expect(emails).toHaveLength(2);
      expect(ownerEmail(emails)).toMatchObject({
        variant: 'DISCUSS',
        actionLink: `${BILLING}?request=custom-plan`,
      });
      expect(emails[1]).toBe(NEEDED_EMAIL);
      expect(ctx.customPlanMail.needed).toHaveBeenCalledWith(sub);
    });

    it('an open «Сеть» request: REQUESTED with the plain billing link, the platform already knows', async () => {
      const ctx = setup();

      const emails = await ctx.service.build(
        subscription({ customPlanRequestedAt: minsk('2026-11-20') }),
        TRIAL_ENDING,
        NOW,
      );

      expect(emails).toHaveLength(1);
      expect(ownerEmail(emails)).toMatchObject({
        variant: 'REQUESTED',
        actionLink: BILLING,
      });
      expect(ctx.usage.suggestedPlan).not.toHaveBeenCalled();
      expect(ctx.customPlanMail.needed).not.toHaveBeenCalled();
    });

    it('an open payment wins over an open «Сеть» request', async () => {
      const ctx = setup();
      ctx.payments.findPendingByBrand.mockResolvedValue(
        payment({ status: SubscriptionPaymentStatus.PENDING }),
      );

      const emails = await ctx.service.build(
        subscription({ customPlanRequestedAt: minsk('2026-11-20') }),
        TRIAL_ENDING,
        NOW,
      );

      expect(emails).toHaveLength(1);
      expect(ownerEmail(emails)).toMatchObject({ variant: 'PENDING' });
      expect(ctx.customPlanMail.needed).not.toHaveBeenCalled();
    });

    it('a standard plan fits: the suggestion, no admin email', async () => {
      const ctx = setup();
      ctx.usage.suggestedPlan.mockResolvedValue(START);

      const emails = await ctx.service.build(subscription(), TRIAL_ENDING, NOW);

      expect(emails).toHaveLength(1);
      expect(ownerEmail(emails)).toMatchObject({
        planName: START.name,
        suggestedPlan: true,
        actionLink: BILLING,
      });
      expect(ownerEmail(emails).variant).toBeUndefined();
      expect(ctx.customPlanMail.needed).not.toHaveBeenCalled();
    });
  });
});
