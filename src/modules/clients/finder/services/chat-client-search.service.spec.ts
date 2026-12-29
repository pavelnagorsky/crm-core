import { MemorySlidingWindowStore } from '../../../../shared/rate-limit/stores/memory-sliding-window.store.js';
import { Claim } from '../../../access/enums/claim.enum.js';
import { personWith } from '../../../team-bot/testing/team-bot-person.js';
import { SEARCHES_PER_DAY } from '../constants/client-finder.constants.js';
import { ChatClientSearchService } from './chat-client-search.service.js';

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
  const service = new ChatClientSearchService(
    {
      listByBrand: async () =>
        ['loc-1', 'other'].map((id) => ({ id, timezone: 'Europe/Minsk' })),
    } as never,
    finder as never,
    phones as never,
    new MemorySlidingWindowStore(),
  );
  return { service, finder, phones };
}

describe('ChatClientSearchService', () => {
  it('finds clients for the locations of the person', async () => {
    const { service, finder } = setup();
    await expect(
      service.find('brand', 'анна', personWith(Claim.BOOKING), NOW),
    ).resolves.toEqual({
      clients: [
        { id: 'c1', name: 'Анна Ковалёва', phone, lastVisit: '2026-11-13' },
      ],
      totalClients: 7,
      locations: [{ id: 'loc-1', timezone: 'Europe/Minsk' }],
    });
    expect(finder.find).toHaveBeenCalledWith(
      expect.objectContaining({ locationIds: ['loc-1'], pageSize: 5 }),
    );
  });

  it('403 without clients of the business', async () => {
    const { service } = setup();
    await expect(
      service.find('brand', 'анна', personWith(Claim.INVENTORY), NOW),
    ).rejects.toMatchObject({ status: 403 });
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
