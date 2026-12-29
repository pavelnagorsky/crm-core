import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { ClientBotLinks } from './client-bot-links.service.js';

const NOW = new Date('2026-12-30T09:00:00Z');

describe('ClientBotLinks', () => {
  const bots = { findMany: vi.fn() };
  const rows = { findFirst: vi.fn(), create: vi.fn(), updateMany: vi.fn() };
  const accesses = { createMany: vi.fn() };
  const db = {
    clientBot: bots,
    clientBotLink: rows,
    clientBotBookingAccess: accesses,
    $transaction: vi.fn(),
  };
  const links = new ClientBotLinks(testDb(db));
  const chat = { id: 'chat', brandId: 'brand' };

  beforeEach(() => {
    vi.resetAllMocks();
    db.$transaction.mockImplementation((act: (tx: object) => unknown) =>
      act(db),
    );
    bots.findMany.mockResolvedValue([
      { username: 'lokon_bot', status: 'ACTIVE', stoppedAt: null },
    ]);
    rows.create.mockImplementation(({ data }: { data: object }) => data);
  });

  describe('links of staff', () => {
    it('keeps the link of the same target', async () => {
      rows.findFirst.mockResolvedValue({ code: 'kept' });
      await expect(
        links.urlFor('brand', { locationId: 'loc', staffId: 'olga' }),
      ).resolves.toBe('https://t.me/lokon_bot?start=kept');
      expect(rows.create).not.toHaveBeenCalled();
    });

    it('needs no code for the bot itself', async () => {
      await expect(links.urlFor('brand', {})).resolves.toBe(
        'https://t.me/lokon_bot',
      );
      expect(rows.create).not.toHaveBeenCalled();
    });

    it('gives no link while no bot answers clients', async () => {
      bots.findMany.mockResolvedValue([]);
      await expect(
        links.urlFor('brand', { locationId: 'loc' }),
      ).resolves.toBeNull();
      await expect(
        links.bookingUrl({ id: 'b', brandId: 'brand', locationId: 'loc' }),
      ).resolves.toBeNull();
      expect(rows.create).not.toHaveBeenCalled();
    });
  });

  describe('a link to a booking', () => {
    const link = { code: 'code', bookingId: 'booking' };

    it('opens the booking for the first chat', async () => {
      rows.findFirst.mockResolvedValue(link);
      rows.updateMany.mockResolvedValue({ count: 1 });
      await expect(links.open('code', chat, NOW)).resolves.toBe(link);
      expect(rows.updateMany).toHaveBeenCalledWith({
        where: {
          code: 'code',
          OR: [{ usedByChatId: null }, { usedByChatId: 'chat' }],
        },
        data: { usedByChatId: 'chat' },
      });
      expect(accesses.createMany).toHaveBeenCalledWith({
        data: [{ chatId: 'chat', bookingId: 'booking' }],
        skipDuplicates: true,
      });
    });

    it('gives another chat nothing', async () => {
      rows.findFirst.mockResolvedValue(link);
      rows.updateMany.mockResolvedValue({ count: 0 });
      await expect(links.open('code', chat, NOW)).resolves.toBeNull();
      expect(accesses.createMany).not.toHaveBeenCalled();
    });

    it('looks only among live links of the brand', async () => {
      rows.findFirst.mockResolvedValue(null);
      await expect(links.open('code', chat, NOW)).resolves.toBeNull();
      expect(rows.findFirst.mock.calls[0][0].where).toEqual({
        code: 'code',
        brandId: 'brand',
        OR: [{ expiresAt: null }, { expiresAt: { gt: NOW } }],
      });
      expect(db.$transaction).not.toHaveBeenCalled();
    });
  });

  it('opens a link to a master any number of times', async () => {
    const link = { code: 'code', bookingId: null, staffId: 'olga' };
    rows.findFirst.mockResolvedValue(link);
    await expect(links.open('code', chat, NOW)).resolves.toBe(link);
    expect(rows.updateMany).not.toHaveBeenCalled();
  });
});
