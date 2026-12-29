import { Claim } from '../../access/enums/claim.enum.js';
import { personWith } from '../testing/team-bot-person.js';
import { TeamBotClientsService } from './team-bot-clients.service.js';

const NOW = new Date('2026-12-04T09:41:00Z');
const clients = [{ id: 'c1', name: 'Анна Ковалёва' }];

function setup() {
  const search = {
    find: vi.fn(async () => ({
      clients,
      totalClients: 7,
      locations: [{ id: 'loc-1' }],
    })),
  };
  const cards = { open: vi.fn() };
  const service = new TeamBotClientsService(
    search as never,
    { findInBrand: async () => ({}) } as never,
    {
      listInLocation: async (locationId: string) => [
        { id: 's1', name: 'Анна Мастер', status: 'ACTIVE', locationId },
        { id: 's2', name: 'Жанна', status: 'ACTIVE', locationId },
      ],
    } as never,
    cards as never,
    { assertOpen: async () => {}, linkId: async () => 'link' } as never,
  );
  return { service, cards };
}

describe('TeamBotClientsService', () => {
  it('finds clients, and the team for those who see the day of everyone', async () => {
    const { service } = setup();
    await expect(
      service.find('brand', 'анна', personWith(Claim.BOOKING), NOW),
    ).resolves.toEqual({
      clients,
      totalClients: 7,
      staff: [{ id: 's1', name: 'Анна Мастер', locationId: 'loc-1' }],
    });
    await expect(
      service.find('brand', 'анна', personWith(Claim.BOOKING_OWN), NOW),
    ).resolves.toMatchObject({ staff: [] });
    await expect(
      service.find('brand', '45-67', personWith(Claim.BOOKING), NOW),
    ).resolves.toMatchObject({ staff: [] });
  });

  it('403 without clients of the business', async () => {
    const { service, cards } = setup();
    const person = personWith(Claim.INVENTORY);
    await expect(
      service.open('c1', { brandId: 'brand' }, person, NOW),
    ).rejects.toMatchObject({ status: 403 });
    expect(cards.open).not.toHaveBeenCalled();
  });
});
