import { MailingScenarioType } from '@prisma/client';
import { mailingUtmCampaign, resolveMailingLink } from './mailing-link.rules.js';

const NOW = new Date('2026-12-13T10:00:00Z');
const link = {
  serviceId: 'svc',
  staffId: 'st',
  utmCampaign: 'repeat',
  expiresAt: new Date('2027-01-01T00:00:00Z'),
};
const utm = { source: 'klendo', medium: 'sms', campaign: 'repeat' };

describe('mailingUtmCampaign', () => {
  it('names the scenario or the campaign', () => {
    expect(mailingUtmCampaign({ scenario: MailingScenarioType.LAPSED })).toBe('lapsed');
    expect(mailingUtmCampaign({ campaignId: 'abc' })).toBe('campaign-abc');
  });
});

describe('resolveMailingLink', () => {
  it('opens the page with the service, staff and live promotion', () => {
    expect(resolveMailingLink(link, 'lokon', { id: 'p1', code: 'BDAY' }, NOW)).toEqual({
      slug: 'lokon',
      serviceId: 'svc',
      staffId: 'st',
      promotion: { id: 'p1', code: 'BDAY' },
      utm,
    });
  });

  it('opens an expired link without a choice', () => {
    expect(
      resolveMailingLink({ ...link, expiresAt: NOW }, 'lokon', { id: 'p1', code: null }, NOW),
    ).toEqual({ slug: 'lokon', serviceId: null, staffId: null, promotion: null, utm });
  });

  it('drops a promotion that is no longer live', () => {
    expect(resolveMailingLink(link, 'lokon', null, NOW)?.promotion).toBeNull();
  });

  it('has nowhere to lead without a published page', () => {
    expect(resolveMailingLink(link, null, null, NOW)).toBeNull();
  });
});
