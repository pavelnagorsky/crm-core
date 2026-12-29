import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  Prisma,
  PrismaClient,
  StaffNotificationKind,
  StaffNotificationScope,
  StaffNotificationTopic,
  TelegramCardStatus,
} from '@prisma/client';
import { testDb } from '../src/shared/database/transactions/testing/test-database.js';
import { StaffNotificationLinkType } from '../src/modules/staff-notifications/enums/staff-notification-link-type.enum.js';
import { daySummaryDraft } from '../src/modules/staff-notifications/rules/staff-daily-cards.rules.js';
import { StaffNotificationDeliveryService } from '../src/modules/staff-notifications/services/staff-notification-delivery.service.js';
import { StaffNotificationSettingsService } from '../src/modules/staff-notifications/services/staff-notification-settings.service.js';
import { StaffNotificationService } from '../src/modules/staff-notifications/services/staff-notification.service.js';
import { TelegramCardKind } from '../src/modules/telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardsService } from '../src/modules/telegram/services/telegram-cards.service.js';
import { TelegramSettings } from '../src/modules/telegram/services/telegram-settings.service.js';

/**
 * Telegram cards of staff notifications against a real PostgreSQL: whatever runs at once, a person gets one card about
 * one thing, and a card and its notification are saved together or not at all. Needs a migrated database in
 * TEST_DATABASE_URL. The workers need separate transactions, so the rows are really created and are deleted after every
 * test.
 */
const url = process.env.TEST_DATABASE_URL;
const MINSK = 'Europe/Minsk';
const NOW = new Date('2030-01-10T10:00:00Z');

interface World {
  userId: string;
  brandId: string;
  locationId: string;
  linkId: string;
}

describe.skipIf(!url)('Telegram cards of notifications on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url, max: 10 }),
  });
  const config = new ConfigService({
    telegram: {
      botKey: 'a',
      outboxKey: 'b',
      outboxUrl: 'http://bot',
      botUsername: 'klendo_bot',
    },
    frontend: { domain: 'https://klendo.test' },
  });
  const access = {
    staffNotificationAccess: async () => ({ bookings: 'ALL', master: false }),
  };
  const send = vi.fn();
  const cards = new TelegramCardsService(
    testDb(db),
    new TelegramSettings(config),
    {} as never,
    {
      findByUsers: (userIds: string[]) =>
        db.telegramLink.findMany({ where: { userId: { in: userIds } } }),
    } as never,
    { send } as never,
    {} as never,
  );
  const rows = new StaffNotificationService(testDb(db));
  const delivery = new StaffNotificationDeliveryService(
    rows,
    new StaffNotificationSettingsService(
      testDb(db),
      access as never,
      {} as never,
      {} as never,
      cards,
    ),
    {} as never,
    access as never,
    // No email address: only the bell and Telegram are left.
    { findAccessParticipants: async () => [{ email: null }] } as never,
    {} as never,
    {} as never,
    cards,
    { find: async () => ({ timezone: MINSK }) } as never,
    config,
  );
  const worlds: World[] = [];

  beforeEach(() => vi.resetAllMocks());
  afterEach(async () => {
    for (const { userId, brandId, locationId } of worlds.splice(0)) {
      await db.location.deleteMany({ where: { id: locationId } });
      await db.brand.deleteMany({ where: { id: brandId } });
      await db.user.deleteMany({ where: { id: userId } });
    }
  });
  afterAll(() => db.$disconnect());

  async function seed(): Promise<World> {
    const world: World = {
      userId: randomUUID(),
      brandId: randomUUID(),
      locationId: randomUUID(),
      linkId: randomUUID(),
    };
    // Before the rows: a failure halfway is cleaned up too.
    worlds.push(world);
    const { userId, brandId, locationId, linkId } = world;
    await db.user.create({
      data: { id: userId, email: `telegram-cards-${userId}@klendo.test` },
    });
    await db.brand.create({ data: { id: brandId, name: 'STUDIO 12' } });
    await db.location.create({
      data: {
        id: locationId,
        brandId,
        name: 'Центр',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: MINSK,
      },
    });
    await db.telegramLink.create({
      data: {
        id: linkId,
        userId,
        // Above the ids Telegram gives, below 2^52.
        telegramUserId: BigInt(
          4_000_000_000_000_000 + Math.floor(Math.random() * 1e14),
        ),
        chatId: 1n,
        name: 'Test',
      },
    });
    return world;
  }

  async function notice(
    { userId, brandId, locationId }: World,
    overrides: Partial<Prisma.StaffNotificationUncheckedCreateInput> = {},
  ): Promise<string> {
    const bookingId = randomUUID();
    const { id } = await db.staffNotification.create({
      data: {
        userId,
        brandId,
        locationId,
        kind: StaffNotificationKind.BOOKING_REQUESTED,
        sourceEventId: randomUUID(),
        byClient: true,
        bookingId,
        payload: {
          kind: StaffNotificationKind.BOOKING_REQUESTED,
          clientName: 'Анна К.',
          serviceTitle: 'Стрижка',
          staffName: 'Ольга',
          startAt: '2030-01-11T10:00:00.000Z',
          endAt: '2030-01-11T11:00:00.000Z',
          previousStartAt: null,
        },
        link: {
          type: StaffNotificationLinkType.BOOKING,
          locationId,
          bookingId,
        },
        deliverAt: NOW,
        ...overrides,
      },
    });
    return id;
  }

  const cardsOf = ({ linkId }: World) =>
    db.telegramCard.findMany({ where: { linkId } });

  it('one notification taken by several workers gives one card', async () => {
    const world = await seed();
    const id = await notice(world);
    await Promise.all(
      Array.from({ length: 5 }, () => delivery.process(id, NOW)),
    );
    await expect(rows.find(id)).resolves.toMatchObject({ deliveredAt: NOW });
    const [card, ...others] = await cardsOf(world);
    expect(others).toEqual([]);
    expect(card).toMatchObject({ dedupeKey: `${world.linkId}:${id}` });
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0]).toMatchObject([
      { data: { cardId: card.id } },
    ]);
  });

  it('only Telegram is on: the card stays, the row of the bell does not', async () => {
    const world = await seed();
    await db.staffNotificationSettings.create({
      data: {
        userId: world.userId,
        locationId: world.locationId,
        scope: StaffNotificationScope.ALL,
        inApp: [],
        email: [],
        telegram: [StaffNotificationTopic.REQUESTED],
      },
    });
    const id = await notice(world);
    await delivery.process(id, NOW);
    await expect(rows.find(id)).resolves.toBeNull();
    const found = await cardsOf(world);
    expect(found).toHaveLength(1);
    // Nothing in the bell to open as read.
    expect(found[0].payload).toMatchObject({ notificationId: null });
  });

  it('the queue failed: neither the card nor the delivery stays, the next attempt makes both', async () => {
    const world = await seed();
    const id = await notice(world);
    send.mockRejectedValueOnce(new Error('queue'));
    await expect(delivery.process(id, NOW)).rejects.toThrow('queue');
    await expect(rows.find(id)).resolves.toMatchObject({ deliveredAt: null });
    await expect(cardsOf(world)).resolves.toEqual([]);

    await delivery.process(id, NOW);
    await expect(rows.find(id)).resolves.toMatchObject({ deliveredAt: NOW });
    await expect(cardsOf(world)).resolves.toHaveLength(1);
  });

  it('the daily cards made at once by several runs come once', async () => {
    const world = await seed();
    const { linkId, brandId, locationId } = world;
    const draft = daySummaryDraft({
      linkId,
      brandId,
      locationId,
      timezone: MINSK,
      now: NOW,
    });
    const counts = await Promise.all(
      Array.from({ length: 3 }, () =>
        rows.transaction(() => cards.create([draft])),
      ),
    );
    expect(counts.sort()).toEqual([0, 0, 1]);
    await expect(cardsOf(world)).resolves.toHaveLength(1);
  });

  it('an action reads what the person had been told about the booking by then', async () => {
    const world = await seed();
    const other = await seed();
    const bookingId = randomUUID();
    const later = new Date(NOW.getTime() + 1);
    const [before, same, after, waiting, elsewhere, foreign] =
      await Promise.all([
        notice(world, { bookingId, deliveredAt: new Date(NOW.getTime() - 1) }),
        notice(world, { bookingId, deliveredAt: NOW }),
        notice(world, { bookingId, deliveredAt: later }),
        notice(world, { bookingId, deliveredAt: null }),
        notice(world, { deliveredAt: NOW }),
        notice(other, { bookingId, deliveredAt: NOW }),
      ]);
    await rows.transaction(() =>
      rows.markBookingRead(world.userId, bookingId, NOW),
    );
    const readAt = async (id: string) => (await rows.find(id))!.readAt;
    await expect(readAt(before)).resolves.toEqual(NOW);
    await expect(readAt(same)).resolves.toEqual(NOW);
    for (const id of [after, waiting, elsewhere, foreign])
      await expect(readAt(id)).resolves.toBeNull();
  });

  describe('what the person opens in a message', () => {
    const opened = ({ linkId, brandId }: World, bookingId: string) => ({
      linkId,
      kind: TelegramCardKind.BOOKING,
      dedupeKey: null,
      brandId,
      locationId: null,
      bookingId,
      sourceId: null,
      payload: {},
      silent: true,
      sendAt: NOW,
      expiresAt: null,
    });
    const live = (world: World) =>
      db.telegramCard.findMany({
        where: {
          linkId: world.linkId,
          status: { not: TelegramCardStatus.CLOSED },
        },
      });

    it('several presses at once leave one live card in the message', async () => {
      const world = await seed();
      const bookings = Array.from({ length: 5 }, () => randomUUID());
      await Promise.all(bookings.map((id) => cards.open(opened(world, id), 7)));
      await expect(live(world)).resolves.toHaveLength(1);
      await expect(cardsOf(world)).resolves.toHaveLength(5);
      await expect(
        db.telegramLink.findUnique({ where: { id: world.linkId } }),
      ).resolves.toMatchObject({ screenOpenedAt: NOW, awaitedText: null });
    });

    it('a message with a card sent to the person keeps it', async () => {
      const world = await seed();
      const { id } = await db.telegramCard.create({
        data: {
          ...opened(world, randomUUID()),
          kind: TelegramCardKind.NOTICE,
          messageId: 7,
          status: TelegramCardStatus.SENT,
        },
      });
      await cards.open(opened(world, randomUUID()), 7);
      const rows = await live(world);
      expect(rows.map(({ messageId }) => messageId).sort()).toEqual([7, null]);
      expect(rows.find((row) => row.messageId === 7)!.id).toBe(id);
    });

    it('a booking changed later does not touch a closed card', async () => {
      const world = await seed();
      const [first, second] = [randomUUID(), randomUUID()];
      await cards.open(opened(world, first), 7);
      await cards.open(opened(world, second), 7);
      send.mockClear();
      await db.$transaction(() => cards.refreshBooking(first));
      expect(send).toHaveBeenLastCalledWith([]);
      await db.$transaction(() => cards.refreshBooking(second));
      expect(send.mock.lastCall![0]).toHaveLength(1);
    });
  });
});
