import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { ClientBotPageCodes } from './client-bot-page-codes.service.js';

const NOW = new Date('2026-12-30T09:00:00Z');

describe('ClientBotPageCodes', () => {
  const db = {
    clientBotPageCode: {
      findFirst: vi.fn(),
      create: vi.fn(({ data }: { data: object }) => Promise.resolve(data)),
      updateManyAndReturn: vi.fn(),
    },
    clientBotBookingAccess: { create: vi.fn() },
  };
  const phones = { guestOf: vi.fn() };
  const codes = new ClientBotPageCodes(testDb(db), phones as never);

  beforeEach(() => {
    vi.clearAllMocks();
    phones.guestOf.mockResolvedValue(null);
    db.clientBotPageCode.findFirst.mockResolvedValue(null);
  });

  it('is not given to a chat with a phone: the booking finds it by the number', async () => {
    phones.guestOf.mockResolvedValue({ phone: '375291234567' });
    await expect(codes.codeFor('chat', NOW)).resolves.toBeNull();
    expect(db.clientBotPageCode.create).not.toHaveBeenCalled();
  });

  it('lives a day and is shared by the buttons of the chat', async () => {
    const code = await codes.codeFor('chat', NOW);
    expect(code).toHaveLength(12);
    expect(db.clientBotPageCode.create.mock.calls[0][0].data).toMatchObject({
      chatId: 'chat',
      expiresAt: new Date('2026-12-31T09:00:00Z'),
    });
    db.clientBotPageCode.findFirst.mockResolvedValue({ code: 'same' });
    await expect(codes.codeFor('chat', NOW)).resolves.toBe('same');
    expect(db.clientBotPageCode.create).toHaveBeenCalledOnce();
  });

  it('opens the booking to the chat once', async () => {
    const booking = { id: 'booking', brandId: 'brand' };
    db.clientBotPageCode.updateManyAndReturn
      .mockResolvedValueOnce([{ chatId: 'chat' }])
      .mockResolvedValue([]);
    await inTransaction(db, () => codes.redeem('code', booking, NOW));
    await inTransaction(db, () => codes.redeem('code', booking, NOW));
    expect(db.clientBotBookingAccess.create).toHaveBeenCalledOnce();
    expect(db.clientBotBookingAccess.create).toHaveBeenCalledWith({
      data: { chatId: 'chat', bookingId: 'booking' },
    });
    expect(
      db.clientBotPageCode.updateManyAndReturn.mock.calls[0][0],
    ).toMatchObject({
      where: {
        code: 'code',
        usedAt: null,
        expiresAt: { gt: NOW },
        chat: { bot: { brandId: 'brand' } },
      },
    });
  });
});
