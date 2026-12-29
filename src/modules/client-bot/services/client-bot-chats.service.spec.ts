import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { ClientBotChats } from './client-bot-chats.service.js';

describe('ClientBotChats.ofClient', () => {
  it('does not take a chat tied to another card by its phone', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const chats = new ClientBotChats(testDb({ clientBotChat: { findMany } }));
    await chats.ofClient('brand', { id: 'client', phone: '+375291112233' });
    expect(findMany.mock.calls[0][0].where).toMatchObject({
      bot: { brandId: 'brand' },
      phone: {
        OR: [
          { clientId: 'client' },
          { clientId: null, phone: '+375291112233' },
        ],
      },
    });
  });
});
