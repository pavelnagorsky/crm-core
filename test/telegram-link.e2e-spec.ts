import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { testDb } from '../src/shared/database/transactions/testing/test-database.js';
import { TelegramConnectStatus } from '../src/modules/telegram/enums/telegram-connect-status.enum.js';
import { TelegramCabinetLinks } from '../src/modules/telegram/services/telegram-cabinet-links.service.js';
import { TelegramConnectService } from '../src/modules/telegram/services/telegram-connect.service.js';
import { TelegramSettings } from '../src/modules/telegram/services/telegram-settings.service.js';

/**
 * Connecting a Telegram from several requests at once, against a real PostgreSQL: whatever the
 * order, every request gets an answer and there is one Telegram per person and one person per
 * Telegram. Needs a migrated database in TEST_DATABASE_URL. The requests need separate
 * transactions, so the people are really created and are deleted after every test.
 */
const url = process.env.TEST_DATABASE_URL;
const { CONNECTED, EXPIRED, TAKEN } = TelegramConnectStatus;

describe.skipIf(!url)('connecting a Telegram on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url, max: 10 }),
  });
  const enqueue = vi.fn();
  const send = vi.fn();
  const config = new ConfigService({
    telegram: {
      botKey: 'a',
      outboxKey: 'b',
      outboxUrl: 'http://bot',
      botUsername: 'klendo_bot',
    },
    frontend: { domain: 'https://klendo.test' },
  });
  const database = testDb(db);
  const service = new TelegramConnectService(
    database,
    new TelegramSettings(config),
    {
      findById: (id: string) =>
        database.user.findUniqueOrThrow({ where: { id } }),
    } as never,
    { userAccess: async () => null } as never,
    { enqueue } as never,
    new TelegramCabinetLinks(config),
    { send } as never,
  );
  let people: string[] = [];

  beforeEach(() => vi.clearAllMocks());
  afterEach(async () => {
    await db.user.deleteMany({ where: { id: { in: people } } });
    people = [];
  });
  afterAll(() => db.$disconnect());

  async function person(): Promise<string> {
    const { id } = await db.user.create({
      data: { email: `telegram-link-${randomUUID()}@klendo.test` },
    });
    people.push(id);
    return id;
  }

  async function token(sub: string): Promise<string> {
    const issued = await service.issueUrl({ sub, role: 'USER' } as never);
    return new URL(issued.url).searchParams.get('start')!;
  }

  /** Above the ids Telegram gives, below 2^52. */
  const telegram = () =>
    BigInt(4_000_000_000_000_000 + Math.floor(Math.random() * 1e14));

  const connect = (value: string, telegramUserId: bigint) =>
    service.connect(value, {
      telegramUserId,
      chatId: telegramUserId,
      username: null,
      name: 'Test',
    });

  const statuses = async (requests: ReturnType<typeof connect>[]) =>
    (await Promise.all(requests)).map(({ status }) => status).sort();

  it('one link pressed many times from one Telegram connects once', async () => {
    const userId = await person();
    const value = await token(userId);
    const own = telegram();
    const answers = await statuses(
      Array.from({ length: 6 }, () => connect(value, own)),
    );
    expect(new Set(answers)).toEqual(new Set([CONNECTED]));
    expect(await db.telegramLink.count({ where: { userId } })).toBe(1);
    expect(enqueue).toHaveBeenCalledOnce();
  });

  it('one link from two Telegrams connects only one of them', async () => {
    const userId = await person();
    const value = await token(userId);
    await expect(
      statuses([connect(value, telegram()), connect(value, telegram())]),
    ).resolves.toEqual([CONNECTED, EXPIRED]);
    expect(await db.telegramLink.count({ where: { userId } })).toBe(1);
  });

  it('two links of one person leave the Telegram that came last', async () => {
    const userId = await person();
    const values = [await token(userId), await token(userId)];
    const accounts = [telegram(), telegram()];
    await expect(
      statuses(values.map((value, i) => connect(value, accounts[i]))),
    ).resolves.toEqual([CONNECTED, CONNECTED]);
    const links = await db.telegramLink.findMany({ where: { userId } });
    expect(links).toHaveLength(1);
    // The first one is told that another Telegram has replaced it.
    const replaced = accounts.find((id) => id !== links[0].telegramUserId);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0][0].data.replaced.chatId).toBe(
      Number(replaced),
    );
  });

  it('one Telegram for two people goes to one, the other may still use the link', async () => {
    const users = [await person(), await person()];
    const values = [await token(users[0]), await token(users[1])];
    const shared = telegram();
    const answers = await Promise.all(
      values.map((value) => connect(value, shared)),
    );
    expect(answers.map(({ status }) => status).sort()).toEqual([
      CONNECTED,
      TAKEN,
    ]);
    const loser = answers.findIndex(({ status }) => status === TAKEN);
    await expect(connect(values[loser], telegram())).resolves.toMatchObject({
      status: CONNECTED,
      link: { userId: users[loser] },
    });
  });

  it('two people who swap their Telegrams at once both get an answer', async () => {
    const [first, second] = [await person(), await person()];
    const [a, b] = [telegram(), telegram()];
    await connect(await token(first), a);
    await connect(await token(second), b);
    const values = [await token(first), await token(second)];
    await expect(
      statuses([connect(values[0], b), connect(values[1], a)]),
    ).resolves.toEqual([TAKEN, TAKEN]);
    expect(
      await db.telegramLink.findMany({
        where: { userId: { in: [first, second] } },
        select: { userId: true, telegramUserId: true },
        orderBy: { connectedAt: 'asc' },
      }),
    ).toEqual([
      { userId: first, telegramUserId: a },
      { userId: second, telegramUserId: b },
    ]);
  });
});
