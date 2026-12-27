import { SubscriptionAccessService } from '../../subscriptions/services/subscription-access.service.js';
import {
  NOW,
  SETTINGS,
  subscription,
} from '../../testing/admin-billing.fixtures.js';
import { SubscriptionAssessmentService } from '../../usage/services/subscription-assessment.service.js';
import { EnforcementPreviewService } from './enforcement-preview.service.js';

it('counts who would be closed and who is over the limit, with the blocking still off', async () => {
  const settings = {
    get: async () => ({ ...SETTINGS, enforcementEnabled: false }),
  };
  const ended = {
    paidUntil: new Date('2026-06-01T00:00:00Z'),
    accessEndsAt: new Date('2026-06-01T00:00:00Z'),
  };
  const access = new SubscriptionAccessService(
    {} as never,
    settings as never,
    { findAllCached: async () => [] } as never,
    {} as never,
    {} as never,
  );
  const usage = {
    usageByBrands: async () =>
      new Map([
        ['fits', { staff: 1, locations: 1 }],
        ['over', { staff: 9, locations: 1 }],
        ['ended', { staff: 9, locations: 1 }],
        ['suspended', { staff: 1, locations: 1 }],
      ]),
  };
  const service = new EnforcementPreviewService(
    {
      findMany: async () => [
        subscription('fits'),
        subscription('over'),
        subscription('ended', ended),
        subscription('suspended', { suspendedAt: NOW }),
      ],
    } as never,
    settings as never,
    new SubscriptionAssessmentService(access, usage as never),
  );
  expect(await service.count(NOW)).toEqual({ accessClosed: 2, overLimit: 1 });
});
