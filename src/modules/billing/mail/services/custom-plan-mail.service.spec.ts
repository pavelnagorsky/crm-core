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

function setup(adminNotifyEmail: string | null = 'sales@klendo.example') {
  const users = { findById: vi.fn().mockResolvedValue(OWNER) };
  const accessService = {
    findOwnerIdsByBrands: vi
      .fn()
      .mockResolvedValue(new Map([['brand-1', ['owner-1', 'owner-2']]])),
  };
  const service = new CustomPlanMailService(
    new BillingMailSender({} as never, {} as never),
    new BillingLinkService({
      get: () => ({ domain: 'https://klendo.by' }),
    } as never),
    { get: vi.fn().mockResolvedValue({ adminNotifyEmail }) } as never,
    { findName: vi.fn().mockResolvedValue('Лето') } as never,
    users as never,
    { usage: vi.fn().mockResolvedValue({ staff: 7, locations: 2 }) } as never,
    accessService as never,
  );
  return { service, users, accessService };
}

describe('CustomPlanMailService', () => {
  const sub = subscription({ accessEndsAt: minsk('2026-12-01') });

  it('sends the owner request to the admin address with the owner and the team', async () => {
    const ctx = setup();

    const [email, ...rest] = await ctx.service.requested(
      sub,
      'owner-1',
      '12 мастеров',
    );

    expect(rest).toEqual([]);
    expect(email.emailTemplate).toBe(EmailTemplate.ADMIN_CUSTOM_PLAN_REQUESTED);
    expect(email.toEmail()).toEqual({
      to: 'sales@klendo.example',
      data: expect.objectContaining({
        brandName: 'Лето',
        actionLink: 'https://klendo.by/admin/billing/subscriptions/brand-1',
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

  it('sends nothing without the admin address', async () => {
    const ctx = setup(null);

    await expect(ctx.service.needed(sub)).resolves.toEqual([]);
  });
});
