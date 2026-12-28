import { ExpiringSubscription } from '../../billing/interfaces/expiring-subscription.interface.js';
import { businessRow, NOW } from '../testing/business-row.js';
import { expectedRenewals } from './expected-renewals.js';

const expiring = (brandId: string, expected: object | null = {}) =>
  ({ brandId, expected }) as unknown as ExpiringSubscription;

describe('expectedRenewals', () => {
  it('leaves out who does not pay, who leaves and who is not counted', () => {
    const living = [
      businessRow('pays'),
      businessRow('trial'),
      businessRow('leaves', { profile: { notRenewingAt: NOW } }),
    ];
    expect(
      expectedRenewals(
        [
          expiring('pays'),
          expiring('trial', null),
          expiring('leaves'),
          expiring('test'),
        ],
        living,
      ).map(({ brandId }) => brandId),
    ).toEqual(['pays']);
  });
});
