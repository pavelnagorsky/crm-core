import { addMinutes, subMinutes } from 'date-fns';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { TelegramConnectStatus } from '../../telegram/enums/telegram-connect-status.enum.js';
import { hashLinkToken } from '../../telegram/utils/link-token.js';
import { ClientBotCreationStatus } from '../enums/client-bot-creation-status.enum.js';
import { ClientBotCreations } from './client-bot-creations.service.js';

const NOW = new Date('2026-12-30T09:00:00Z');
const { READY, EXPIRED, OTHER_PERSON } = ClientBotCreationStatus;

describe('ClientBotCreations', () => {
  const creation = {
    id: 'creation',
    brandId: 'brand',
    userId: 'owner',
    usedAt: null,
    createdAt: subMinutes(NOW, 5),
    expiresAt: addMinutes(NOW, 25),
  };
  const contact = { telegramUserId: 7n } as never;
  const clientBotCreation = {
    deleteMany: vi.fn(),
    create: vi.fn(),
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  };
  const access = { findOwnerIdsByBrands: vi.fn(), userAccess: vi.fn() };
  const people = { findByUser: vi.fn() };
  const connecting = { connectNow: vi.fn() };
  const creations = new ClientBotCreations(
    testDb({ clientBotCreation, $transaction: vi.fn() }),
    { enabled: true, values: { managerUsername: 'klendo_bot' } } as never,
    access as never,
    { findById: async () => ({ name: 'STUDIO 12' }) } as never,
    people as never,
    connecting as never,
  );

  beforeEach(() => {
    vi.resetAllMocks();
    clientBotCreation.findUnique.mockResolvedValue(creation);
    clientBotCreation.findFirst.mockResolvedValue(creation);
    access.findOwnerIdsByBrands.mockResolvedValue(
      new Map([['brand', ['owner']]]),
    );
    access.userAccess.mockResolvedValue({ sessionsRevokedAt: null });
    people.findByUser.mockResolvedValue({ telegramUserId: 7n });
  });

  it('makes one working link and keeps only the hash of its token', async () => {
    const { url, expiresAt } = await creations.start('brand', 'owner', NOW);
    const token = url.replace('https://t.me/klendo_bot?start=nb_', '');
    expect(expiresAt).toEqual(addMinutes(NOW, 30));
    expect(clientBotCreation.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'owner', usedAt: null },
    });
    expect(clientBotCreation.create).toHaveBeenCalledWith({
      data: {
        brandId: 'brand',
        userId: 'owner',
        tokenHash: hashLinkToken(token),
        expiresAt,
      },
    });
  });

  it('remembers who opened the link and suggests a name', async () => {
    expect(await creations.open('token', contact, NOW)).toMatchObject({
      status: READY,
      brandName: 'STUDIO 12',
      username: expect.any(String),
    });
    expect(clientBotCreation.update).toHaveBeenCalledWith({
      where: { id: 'creation' },
      data: { telegramUserId: 7n },
    });
  });

  it.each([
    ['unknown', null],
    ['used', { ...creation, usedAt: NOW }],
    ['over', { ...creation, expiresAt: NOW }],
  ])('refuses a link that is %s', async (_, found) => {
    clientBotCreation.findUnique.mockResolvedValue(found);
    const { status } = await creations.open('token', contact, NOW);
    expect(status).toBe(EXPIRED);
    expect(clientBotCreation.update).not.toHaveBeenCalled();
  });

  it.each([
    ['is not an owner any more', new Map([['brand', ['other']]]), null],
    ['has reset the password', new Map([['brand', ['owner']]]), NOW.getTime()],
  ])(
    'the link stops when its person %s',
    async (_, owners, sessionsRevokedAt) => {
      access.findOwnerIdsByBrands.mockResolvedValue(owners);
      access.userAccess.mockResolvedValue({ sessionsRevokedAt });
      const { status } = await creations.open('token', contact, NOW);
      expect(status).toBe(EXPIRED);
      expect(await creations.findOpened(7n, NOW)).toBeNull();
    },
  );

  const { CONNECTED, ...refusals } = TelegramConnectStatus;
  it.each([
    ['their own Telegram', { telegramUserId: 7n }, null, READY],
    ['another Telegram', { telegramUserId: 8n }, null, OTHER_PERSON],
    ['a Telegram connected now', null, CONNECTED, READY],
    ...Object.values(refusals).map(
      (status) =>
        [`a Telegram not connected: ${status}`, null, status, OTHER_PERSON] as [
          string,
          null,
          TelegramConnectStatus,
          ClientBotCreationStatus,
        ],
    ),
  ])('opened from %s', async (_, link, connect, expected) => {
    people.findByUser.mockResolvedValue(link);
    connecting.connectNow.mockResolvedValue({ status: connect });
    const { status } = await creations.open('token', contact, NOW);
    expect(status).toBe(expected);
    expect(connecting.connectNow).toHaveBeenCalledTimes(link ? 0 : 1);
  });

  it.each([
    [1, true],
    [0, false],
  ])('is used once: %i row changed', async (count, expected) => {
    clientBotCreation.updateMany.mockResolvedValue({ count });
    expect(
      await inTransaction({ clientBotCreation }, () =>
        creations.use('creation', NOW),
      ),
    ).toBe(expected);
  });
});
