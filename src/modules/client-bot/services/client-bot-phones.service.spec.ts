import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ClientBotPhones } from './client-bot-phones.service.js';

const NOW = new Date('2026-12-30T09:00:00Z');

describe('ClientBotPhones', () => {
  const rows = {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
    create: vi.fn(),
    deleteMany: vi.fn(),
  };
  const accesses = { deleteMany: vi.fn() };
  const pageCodes = { deleteMany: vi.fn() };
  const db = {
    clientBotPhone: rows,
    clientBotBookingAccess: accesses,
    clientBotPageCode: pageCodes,
    $executeRaw: vi.fn(),
    $transaction: vi.fn(),
  };
  const phones = new ClientBotPhones(testDb(db));
  const chat = { id: 'chat', botId: 'bot' };

  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation(
      (act: ((tx: object) => unknown) | unknown[]) =>
        typeof act === 'function' ? act(db) : Promise.all(act),
    );
    rows.findUnique.mockResolvedValue(null);
  });

  it('moves the phone here from another chat of the same bot only', async () => {
    await phones.confirm(chat, '+375 (29) 123-45-67', NOW);
    expect(rows.deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [{ chatId: 'chat' }, { botId: 'bot', phone: '+375291234567' }],
      },
    });
    expect(rows.create).toHaveBeenCalledWith({
      data: {
        botId: 'bot',
        chatId: 'chat',
        phone: '+375291234567',
        confirmedAt: NOW,
        lastUsedAt: NOW,
      },
    });
  });

  it('keeps the client tied by staff when the same phone comes again', async () => {
    rows.findUnique.mockResolvedValue({ id: 'row', phone: '+375291234567' });
    await phones.confirm(chat, '375291234567', NOW);
    expect(rows.update).toHaveBeenCalledWith({
      where: { id: 'row' },
      data: { confirmedAt: NOW, lastUsedAt: NOW },
    });
    expect(rows.deleteMany).not.toHaveBeenCalled();
    expect(rows.create).not.toHaveBeenCalled();
  });

  it('refuses what is not a phone and writes nothing', async () => {
    await expect(phones.confirm(chat, 'номер', NOW)).rejects.toMatchObject({
      errorCode: ErrorCode.CLIENT_BOT_PHONE_INVALID.code,
      status: 422,
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('does not count a phone nobody used for a year', async () => {
    rows.findFirst.mockResolvedValue(null);
    await expect(phones.guestOf('chat', NOW)).resolves.toBeNull();
    expect(rows.findFirst.mock.calls[0][0].where).toEqual({
      chatId: 'chat',
      lastUsedAt: { gt: new Date('2025-12-30T09:00:00Z') },
    });
  });

  it('forgets the bookings of links and the codes of the page together with the phone', async () => {
    await phones.forget('chat');
    const where = { where: { chatId: 'chat' } };
    expect(rows.deleteMany).toHaveBeenCalledWith(where);
    expect(accesses.deleteMany).toHaveBeenCalledWith(where);
    expect(pageCodes.deleteMany).toHaveBeenCalledWith(where);
  });
});
