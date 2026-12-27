import { BLOCKED_OPERATIONS } from '../constants/blocked-operations.js';
import { blockedOperation } from './blocked-operation.js';

describe('blockedOperation', () => {
  it.each(BLOCKED_OPERATIONS.map((rule) => [rule.method, rule.template]))(
    'closes %s %s by template',
    (method, template) => {
      expect(
        blockedOperation(method === '*' ? 'POST' : method, template),
      ).toBeDefined();
    },
  );

  it.each([
    ['POST', '/auth/login'],
    ['POST', '/AUTH/refresh'],
    ['PUT', '/users/me'],
    ['DELETE', '/users/me/'],
    ['POST', '/users/me/telegram/link-token'],
    ['POST', '/assistant/actions/a1/confirm'],
    ['GET', '/public/booking-links/abc'],
    ['POST', '/telegram/session'],
    ['GET', '/telegram/cards/c1'],
    ['POST', '/public/locations/l1/phone-verifications'],
    ['DELETE', '/public/bookings/me/mailings-opt-out'],
    ['DELETE', '/brands/0b9c0f9e-1111-4111-8111-111111111111'],
    ['POST', '/brands/b1/access/invitations'],
    ['GET', '/brands/b1/access/invitations/i1/link'],
    ['PATCH', '/locations/l1/access/policies'],
    ['POST', '/private-files'],
    ['DELETE', '/private-files/f1'],
    ['GET', '/admin/notifications/emails/e1/preview'],
    ['POST', '/admin/billing/payments/p1/confirm'],
    ['POST', '/admin/billing/payments/p1/details-sent'],
    ['GET', '/admin/billing/payments/export'],
    ['POST', '/admin/billing/subscriptions/b1/custom-plan/close'],
    ['PUT', '/admin/billing/settings'],
    ['PUT', '/admin/billing/settings/'],
    ['GET', '/health'],
    ['GET', '/admin/ai-connections'],
    ['DELETE', '/brands/b1/ai-connections/c1'],
  ])('closes the real path %s %s', (method, path) => {
    expect(blockedOperation(method, path)).toBeDefined();
  });

  it.each([
    ['GET', '/users/me'],
    ['GET', '/users/me/telegram'],
    ['GET', '/public/billing/plans'],
    ['GET', '/brands/b1'],
    ['PUT', '/brands/b1'],
    ['GET', '/brands/b1/access/memberships'],
    ['GET', '/admin/notifications/emails'],
    ['POST', '/admin/billing/plans'],
    ['GET', '/admin/billing/payments'],
    ['GET', '/admin/billing/payments/summary'],
    ['POST', '/admin/billing/payments/p1/preview'],
    ['POST', '/admin/billing/subscriptions/b1/payments/preview'],
    ['POST', '/admin/billing/subscriptions/b1/prolong'],
    ['GET', '/admin/billing/settings'],
    ['GET', '/brands/b1/subscription/payments'],
  ])('leaves %s %s open', (method, path) => {
    expect(blockedOperation(method, path)).toBeUndefined();
  });
});
