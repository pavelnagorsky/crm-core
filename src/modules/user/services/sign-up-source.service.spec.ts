import { TrafficSource } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { BookingTrafficService } from '../../booking-traffic/services/booking-traffic.service.js';
import { SignUpSourceService } from './sign-up-source.service.js';

const NOW = new Date('2026-12-27T12:00:00Z');

function setup() {
  const user = { updateMany: vi.fn().mockResolvedValue({ count: 1 }) };
  const traffic = new BookingTrafficService(testDb(), {
    get: () => ({ domain: 'https://klendo.by' }),
  } as never);
  return { user, service: new SignUpSourceService(testDb({ user }), traffic) };
}

describe('SignUpSourceService', () => {
  it('writes the classified source once, for an account younger than 7 days', async () => {
    const { service, user } = setup();

    await service.save(
      'user-1',
      { utmSource: 'google', utmMedium: 'cpc', utmCampaign: 'winter' },
      NOW,
    );

    expect(user.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        id: 'user-1',
        signUpSource: null,
        createdAt: { gte: new Date('2026-12-20T12:00:00Z') },
      },
      data: {
        signUpSource: TrafficSource.PAID_ADS,
        signUpSourceDetail: 'google',
        signUpCampaign: 'winter',
      },
    });
  });

  it.each([{}, { referrerHost: 'klendo.by' }])(
    'an empty visit or our own page is a direct one: %j',
    async (touch) => {
      const { service, user } = setup();

      await service.save('user-1', touch, NOW);

      expect(user.updateMany.mock.calls[0][0].data).toEqual({
        signUpSource: TrafficSource.DIRECT,
        signUpSourceDetail: null,
        signUpCampaign: null,
      });
    },
  );
});
