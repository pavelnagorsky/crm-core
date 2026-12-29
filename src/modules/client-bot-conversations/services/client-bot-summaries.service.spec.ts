import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { ClientBotSummaries } from './client-bot-summaries.service.js';

describe('ClientBotSummaries.of', () => {
  it('counts the last 30 days in all sources', async () => {
    const count = vi.fn().mockResolvedValue(3);
    const countActive = vi.fn().mockResolvedValue(40);
    const countCreatedInBot = vi.fn().mockResolvedValue(12);
    const summaries = new ClientBotSummaries(
      testDb({ clientBotConversation: { count } }),
      { countActive } as never,
      { countCreatedInBot } as never,
    );
    const since = new Date('2026-11-26T09:00:00Z');

    expect(
      await summaries.of('brand', new Date('2026-12-26T09:00:00Z')),
    ).toEqual({ since, people: 40, bookings: 12, staffTalks: 3 });
    expect(countActive).toHaveBeenCalledWith('brand', since);
    expect(countCreatedInBot).toHaveBeenCalledWith('brand', since);
    expect(count.mock.calls[0][0].where.createdAt).toEqual({ gte: since });
  });
});
