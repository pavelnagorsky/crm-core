import { Prisma } from '@prisma/client';
import { EmailTemplate } from '../../../notifications/enums/email-template.enum.js';
import { minsk, subscription } from '../../testing/subscription.fixtures.js';
import { BillingLinkService } from './billing-link.service.js';
import { BillingMailSender } from './billing-mail-sender.service.js';
import { CustomPlanMailService } from './custom-plan-mail.service.js';

const OWNER = {
  id: 'owner-1',
  firstName: 'Анна',
  lastName: 'Петрова',
  email: 'anna@example.test',
  phone: '+375291234567',
};

function setup() {
  const users = { findById: vi.fn().mockResolvedValue(OWNER) };
  const accessService = {
    findOwnerIdsByBrands: vi
      .fn()
      .mockResolvedValue(new Map([['brand-1', ['owner-1', 'owner-2']]])),
  };
  const service = new CustomPlanMailService(
    new BillingMailSender(
      accessService as never,
      {
        findVerifiedContacts: vi.fn().mockResolvedValue([OWNER]),
      } as never,
      {
        getOrThrow: () => ({ supportEmail: 'support@klendo.example' }),
      } as never,
    ),
    new BillingLinkService({
      get: () => ({ domain: 'https://klendo.by' }),
    } as never),
    { findName: vi.fn().mockResolvedValue('Лето') } as never,
    users as never,
    { usage: vi.fn().mockResolvedValue({ staff: 7, locations: 2 }) } as never,
    accessService as never,
  );
  return { service, users, accessService };
}

describe('CustomPlanMailService', () => {
  const sub = subscription({ accessEndsAt: minsk('2026-12-01') });

  it('tells the owners the agreed price, says nothing without one', async () => {
    const { service } = setup();
    const agreed = {
      ...sub,
      plan: { name: 'Сеть' },
      billingPeriod: 'YEAR',
      customCurrency: 'BYN',
      customYearlyPrice: new Prisma.Decimal(1090),
    } as never;
    const [email] = await service.priceAgreed(agreed);
    expect(email.emailTemplate).toBe(EmailTemplate.SUBSCRIPTION_PRICE_AGREED);
    expect(email.toEmail()).toEqual({
      to: 'anna@example.test',
      data: expect.objectContaining({
        amount: '1090.00 BYN',
        planName: 'Сеть',
        billingPeriod: 'YEAR',
        actionLink: 'https://klendo.by/app/brands/brand-1/billing',
      }),
    });
    expect(
      await service.priceAgreed({
        ...(agreed as object),
        customYearlyPrice: null,
      } as never),
    ).toEqual([]);
  });

  it('sends the owner request to the support mailbox with the owner and the team', async () => {
    const ctx = setup();

    const [email, ...rest] = await ctx.service.requested(
      sub,
      'owner-1',
      '12 мастеров',
    );

    expect(rest).toEqual([]);
    expect(email.emailTemplate).toBe(EmailTemplate.ADMIN_CUSTOM_PLAN_REQUESTED);
    expect(email.toEmail()).toEqual({
      to: 'support@klendo.example',
      data: expect.objectContaining({
        brandName: 'Лето',
        actionLink:
          'https://klendo.by/admin/businesses/brand-1?tab=subscription',
        ownerName: 'Анна Петрова',
        ownerEmail: 'anna@example.test',
        ownerPhone: '+375291234567',
        staffCount: 7,
        locationCount: 2,
        lastDay: new Date(minsk('2026-12-01').getTime() - 1),
        comment: '12 мастеров',
      }),
    });
    expect(email.toEmail().data.variant).toBeUndefined();
    expect(ctx.accessService.findOwnerIdsByBrands).not.toHaveBeenCalled();
  });

  it('NEEDED names the first owner of the brand', async () => {
    const ctx = setup();

    const [email] = await ctx.service.needed(sub);

    expect(email.toEmail().data).toMatchObject({
      variant: 'NEEDED',
      ownerName: 'Анна Петрова',
    });
    expect(ctx.users.findById).toHaveBeenCalledWith('owner-1');
  });
});
