import { Claim } from '../../access/enums/claim.enum.js';
import { SEARCHES_PER_DAY } from '../constants/team-bot.constants.js';
import { MemorySlidingWindowStore } from '../../../shared/rate-limit/stores/memory-sliding-window.store.js';
import { personWith } from '../testing/team-bot-person.js';
import { TeamBotClientsService } from './team-bot-clients.service.js';

const NOW = new Date('2026-12-04T09:41:00Z');
const phone = { text: '···-45-67', whole: false };

function setup() {
  const finder = {
    find: vi.fn(async () => ({
      items: [
        {
          id: 'c1',
          firstName: 'Анна',
          lastName: 'Ковалёва',
          phone,
          visitsCount: 4,
          // The next day in Minsk already.
          lastVisitAt: new Date('2026-11-12T22:00:00Z'),
        },
      ],
      totalItems: 7,
    })),
  };
  const phones = {
    reach: async () => ({ all: false, locationIds: [], staffIds: [] }),
    mayTry: vi.fn(async () => true),
  };
  const cards = { open: vi.fn() };
  const service = new TeamBotClientsService(
    {
      listByBrand: async () =>
        ['loc-1', 'other'].map((id) => ({ id, timezone: 'Europe/Minsk' })),
    } as never,
    finder as never,
    phones as never,
    { findInBrand: async () => ({}) } as never,
    {
      listInLocation: async (locationId: string) => [
        { id: 's1', name: 'Анна Мастер', status: 'ACTIVE', locationId },
        { id: 's2', name: 'Жанна', status: 'ACTIVE', locationId },
      ],
    } as never,
    cards as never,
    { assertOpen: async () => {}, linkId: async () => 'link' } as never,
    new MemorySlidingWindowStore(),
  );
  return { service, finder, phones, cards };
}

describe('TeamBotClientsService', () => {
  it('finds clients, and the team for those who see the day of everyone', async () => {
    const { service, finder } = setup();
    await expect(
      service.find('brand', 'анна', personWith(Claim.BOOKING), NOW),
    ).resolves.toEqual({
      clients: [
        { id: 'c1', name: 'Анна Ковалёва', phone, lastVisit: '2026-11-13' },
      ],
      totalClients: 7,
      staff: [{ id: 's1', name: 'Анна Мастер', locationId: 'loc-1' }],
    });
    expect(finder.find).toHaveBeenCalledWith(
      expect.objectContaining({ locationIds: ['loc-1'], pageSize: 5 }),
    );
    await expect(
      service.find('brand', 'анна', personWith(Claim.BOOKING_OWN), NOW),
    ).resolves.toMatchObject({ staff: [] });
    await expect(
      service.find('brand', '45-67', personWith(Claim.BOOKING), NOW),
    ).resolves.toMatchObject({ staff: [] });
  });

  it('403 without clients of the business, also to open one', async () => {
    const { service, cards } = setup();
    const person = personWith(Claim.INVENTORY);
    await expect(
      service.find('brand', 'анна', person, NOW),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.open('c1', { brandId: 'brand' }, person, NOW),
    ).rejects.toMatchObject({ status: 403 });
    expect(cards.open).not.toHaveBeenCalled();
  });

  it('429 when the searches or the whole numbers of the day are over', async () => {
    const { service, phones } = setup();
    const person = personWith(Claim.BOOKING_OWN);
    phones.mayTry.mockResolvedValueOnce(false);
    await expect(
      service.find('brand', '291234567', person, NOW),
    ).rejects.toMatchObject({ status: 429 });
    for (let i = 1; i < SEARCHES_PER_DAY; i++)
      await service.find('brand', 'анна', person, NOW);
    await expect(
      service.find('brand', 'анна', person, NOW),
    ).rejects.toMatchObject({ status: 429 });
  });
});
