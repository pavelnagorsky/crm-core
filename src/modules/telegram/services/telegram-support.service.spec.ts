import { BusinessRole } from '@prisma/client';
import { SubscriptionState } from '../../billing/enums/subscription-state.enum.js';
import { linkRow } from '../testing/telegram-rows.js';
import { TelegramSupportService } from './telegram-support.service.js';

const plan = {
  planName: 'Команда',
  state: SubscriptionState.ACTIVE,
  lastAccessDate: '2027-01-31',
};

function setup(link = linkRow() as ReturnType<typeof linkRow> | null) {
  return new TelegramSupportService(
    { findByTelegram: async () => link } as never,
    {
      userAccess: async () => ({
        brandMemberships: [{ brandId: 'b-own', role: BusinessRole.OWNER }],
        locationMemberships: [
          { brandId: 'b-job', locationId: 'l-1', role: BusinessRole.STAFF },
          { brandId: 'b-job', locationId: 'l-2', role: BusinessRole.MANAGER },
          { brandId: 'b-own', locationId: 'l-3', role: BusinessRole.STAFF },
        ],
      }),
    } as never,
    {
      findById: async () => ({
        firstName: 'Ольга',
        lastName: null,
        email: 'olga@example.com',
      }),
    } as never,
    {
      findNames: async () =>
        new Map([
          ['b-own', 'Локон'],
          ['b-job', 'Аура'],
        ]),
    } as never,
    { planSummary: async () => plan } as never,
    { adminSubscription: (id: string) => `https://k.test/${id}` } as never,
  );
}

describe('TelegramSupportService', () => {
  it('gives each business once with the highest role, own ones first', async () => {
    await expect(setup().findPerson(100n)).resolves.toEqual({
      name: 'Ольга',
      email: 'olga@example.com',
      brands: [
        {
          name: 'Локон',
          role: BusinessRole.OWNER,
          adminUrl: 'https://k.test/b-own',
          ...plan,
        },
        {
          name: 'Аура',
          role: BusinessRole.MANAGER,
          adminUrl: 'https://k.test/b-job',
          ...plan,
        },
      ],
    });
  });

  it('knows nobody without a live connection', async () => {
    await expect(setup(null).findPerson(100n)).resolves.toBeNull();
  });
});
