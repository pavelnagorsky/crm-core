import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TelegramLink, TelegramLinkToken, UserRole } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { TelegramConnectStatus } from '../enums/telegram-connect-status.enum.js';
import { linkRow, NOW } from '../testing/telegram-rows.js';
import { hashLinkToken } from '../utils/link-token.js';
import { TelegramCabinetLinks } from './telegram-cabinet-links.service.js';
import { TelegramConnectService } from './telegram-connect.service.js';
import { TelegramSettings } from './telegram-settings.service.js';

const PAGE =
  'https://klendo.by/app/locations/location-1/notifications?tab=mine';
const telegram = {
  botKey: 'a',
  outboxKey: 'b',
  outboxUrl: 'http://bot',
  botUsername: 'klendo_bot',
};
const contact = {
  telegramUserId: 200n,
  chatId: 200n,
  username: 'olga_new',
  name: 'Ольга',
};

interface Person {
  id: string;
  email?: string | null;
  role?: UserRole;
  sessionsRevokedAt?: Date | null;
}

function setup(
  options: {
    links?: TelegramLink[];
    people?: Person[];
    token?: Partial<TelegramLinkToken>;
    config?: object;
  } = {},
) {
  let links = [...(options.links ?? [])];
  const token: TelegramLinkToken = {
    id: 'token-1',
    userId: 'user-1',
    tokenHash: hashLinkToken('token'),
    expiresAt: new Date(NOW.getTime() + 5 * 60_000),
    usedAt: null,
    usedBy: null,
    ...options.token,
  };
  const people = options.people ?? [
    { id: 'user-1', email: 'olga@klendo.test' },
    { id: 'user-2' },
  ];
  const tx = {
    $executeRaw: vi.fn(),
    telegramLinkToken: {
      create: vi.fn(),
      findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) =>
        where.tokenHash === token.tokenHash ? { ...token } : null,
      ),
      update: vi.fn(async ({ data }: { data: object }) =>
        Object.assign(token, data),
      ),
    },
    telegramLink: {
      findUnique: vi.fn(
        async ({ where }: { where: Partial<TelegramLink> }) =>
          links.find(
            (link) =>
              link.userId === where.userId ||
              link.telegramUserId === where.telegramUserId,
          ) ?? null,
      ),
      deleteMany: vi.fn(async ({ where }: { where: { id: string } }) => {
        links = links.filter((link) => link.id !== where.id);
      }),
      create: vi.fn(async ({ data }: { data: Partial<TelegramLink> }) => {
        const link = linkRow({ id: 'link-new', ...data });
        links.push(link);
        return link;
      }),
    },
  };
  const db = {
    ...tx,
    $transaction: (run: (client: typeof tx) => Promise<unknown>) => run(tx),
  };
  const users = {
    findById: vi.fn(async (id: string) => ({
      role: UserRole.USER,
      email: null,
      sessionsRevokedAt: null,
      ...people.find((person) => person.id === id),
    })),
  };
  const notifications = { enqueue: vi.fn() };
  const queue = { send: vi.fn() };
  const config = new ConfigService({
    telegram: options.config ?? telegram,
    frontend: { domain: 'https://klendo.by' },
  });
  const service = new TelegramConnectService(
    testDb(db),
    new TelegramSettings(config),
    users as never,
    {
      userAccess: async () => ({
        locationMemberships: [{ locationId: 'location-1' }],
      }),
    } as never,
    notifications as never,
    new TelegramCabinetLinks(config),
    queue as never,
  );
  return { service, tx, token, notifications, queue, links: () => links };
}

const user = (role: UserRole = UserRole.USER) => ({
  sub: 'user-1',
  role,
  brandMemberships: [],
  locationMemberships: [],
});

describe('TelegramConnectService.issueUrl', () => {
  it('stores only the hash of the token, for 10 minutes', async () => {
    const { service, tx } = setup();
    const { url, expiresAt } = await service.issueUrl(user(), NOW);
    const token = new URL(url).searchParams.get('start')!;
    expect(url).toBe(`https://t.me/klendo_bot?start=${token}`);
    expect(token).toMatch(/^[\w-]{43}$/);
    expect(expiresAt.getTime() - NOW.getTime()).toBe(600_000);
    expect(tx.telegramLinkToken.create).toHaveBeenCalledWith({
      data: { userId: 'user-1', tokenHash: hashLinkToken(token), expiresAt },
    });
  });

  it('refuses a server without the bot', async () => {
    await expect(
      setup({ config: {} }).service.issueUrl(user()),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('TelegramConnectService.connect', () => {
  it('connects, spends the token and tells the person by email', async () => {
    const { service, token, notifications, queue, links } = setup();
    const result = await service.connect('token', contact, NOW);
    expect(result.status).toBe(TelegramConnectStatus.CONNECTED);
    expect(links()).toEqual([result.link]);
    expect(result.link).toMatchObject({
      userId: 'user-1',
      telegramUserId: 200n,
      // The time of the link: a password reset running right now still stops the connection.
      connectedAt: new Date(token!.expiresAt.getTime() - 600_000),
    });
    expect(token).toMatchObject({ usedAt: NOW, usedBy: 200n });
    expect(notifications.enqueue.mock.calls[0][0].toEmail()).toEqual({
      to: 'olga@klendo.test',
      data: { account: 'Ольга (@olga_new)', actionLink: PAGE },
    });
    expect(queue.send).not.toHaveBeenCalled();
  });

  it('connects a platform admin as anyone else', async () => {
    const { service } = setup({
      people: [{ id: 'user-1', role: UserRole.ADMIN }],
    });
    await expect(service.issueUrl(user(UserRole.ADMIN))).resolves.toBeDefined();
    await expect(service.connect('token', contact, NOW)).resolves.toMatchObject(
      { status: TelegramConnectStatus.CONNECTED },
    );
  });

  it('sends no email to a person without an address', async () => {
    const { service, notifications } = setup({ people: [{ id: 'user-1' }] });
    await service.connect('token', contact, NOW);
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });

  it('answers the same link from the same Telegram again, without a second email', async () => {
    const { service, notifications, links } = setup();
    await service.connect('token', contact, NOW);
    const again = await service.connect('token', contact, NOW);
    expect(again.status).toBe(TelegramConnectStatus.CONNECTED);
    expect(links()).toHaveLength(1);
    expect(notifications.enqueue).toHaveBeenCalledOnce();
  });

  it('does not connect by a used link: from another Telegram or after a disconnect', async () => {
    const used = { usedAt: NOW, usedBy: 200n };
    const own = linkRow({ telegramUserId: 200n });
    await expect(
      setup({ token: used, links: [own] }).service.connect(
        'token',
        { ...contact, telegramUserId: 300n },
        NOW,
      ),
    ).resolves.toEqual({ status: TelegramConnectStatus.EXPIRED, link: null });
    await expect(
      setup({ token: used }).service.connect('token', contact, NOW),
    ).resolves.toEqual({ status: TelegramConnectStatus.EXPIRED, link: null });
  });

  it.each([
    ['unknown', 'other', {}],
    ['old', 'token', { token: { expiresAt: NOW } }],
    [
      'made before a password reset',
      'token',
      { people: [{ id: 'user-1', sessionsRevokedAt: NOW }] },
    ],
  ])('says EXPIRED to a link that is %s', async (_, value, options) => {
    const { service, links } = setup(options);
    await expect(service.connect(value, contact, NOW)).resolves.toEqual({
      status: TelegramConnectStatus.EXPIRED,
      link: null,
    });
    expect(links()).toEqual([]);
  });

  it('replaces the old Telegram and tells its chat', async () => {
    const { service, queue, links } = setup({ links: [linkRow()] });
    await service.connect('token', contact, NOW);
    expect(links()).toEqual([
      expect.objectContaining({ id: 'link-new', telegramUserId: 200n }),
    ]);
    expect(queue.send.mock.calls[0][0]).toEqual([
      {
        data: {
          replaced: {
            chatId: 100,
            account: '@olga_new',
            url: PAGE,
            until: '2026-12-25T12:00:00.500Z',
          },
        },
      },
    ]);
  });

  it('refuses a Telegram of another person and keeps the link usable', async () => {
    const taken = linkRow({ userId: 'user-2', telegramUserId: 200n });
    const { service, token, links } = setup({ links: [taken] });
    await expect(service.connect('token', contact, NOW)).resolves.toEqual({
      status: TelegramConnectStatus.TAKEN,
      link: null,
    });
    expect(token.usedAt).toBeNull();
    expect(links()).toEqual([taken]);
  });

  it('takes a link that ended with the sessions as absent, on both sides', async () => {
    const revoked = new Date('2026-12-22T00:00:00Z');
    const { service, queue, links } = setup({
      links: [
        linkRow(),
        linkRow({ id: 'link-2', userId: 'user-2', telegramUserId: 200n }),
      ],
      people: [
        { id: 'user-1', sessionsRevokedAt: revoked },
        { id: 'user-2', sessionsRevokedAt: revoked },
      ],
    });
    const { status } = await service.connect('token', contact, NOW);
    expect(status).toBe(TelegramConnectStatus.CONNECTED);
    expect(links().map((link) => link.id)).toEqual(['link-new']);
    expect(queue.send).not.toHaveBeenCalled();
  });

  it('keeps the link of the same Telegram connected again by a new token', async () => {
    const own = linkRow({ telegramUserId: 200n });
    const { service, token, notifications, links } = setup({ links: [own] });
    await expect(service.connect('token', contact, NOW)).resolves.toEqual({
      status: TelegramConnectStatus.CONNECTED,
      link: own,
    });
    expect(links()).toEqual([own]);
    expect(token.usedAt).toEqual(NOW);
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });
});
