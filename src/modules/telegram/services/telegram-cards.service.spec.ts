import { NotFoundException } from '@nestjs/common';
import { TelegramCardKind } from '../enums/telegram-card-kind.enum.js';
import { TelegramCardDraft } from '../interfaces/telegram-card-draft.interface.js';
import { cardRow, linkRow } from '../testing/telegram-rows.js';
import { TelegramCardBuilders } from './telegram-card-builders.service.js';
import { TelegramCardsService } from './telegram-cards.service.js';

const SEND_AT = new Date('2026-12-24T12:00:00Z');
const draft = (dedupeKey: string | null, linkId = 'link-1') =>
  ({
    linkId,
    kind: TelegramCardKind.NOTICE,
    dedupeKey,
    brandId: 'brand-1',
    locationId: null,
    bookingId: null,
    sourceId: null,
    payload: {},
    silent: false,
    sendAt: SEND_AT,
    expiresAt: null,
  }) satisfies TelegramCardDraft;

function setup({ enabled = true, live = true } = {}) {
  const db = {
    $queryRaw: vi.fn().mockResolvedValue([{ id: 'link-1' }]),
    telegramCard: {
      createManyAndReturn: vi.fn(async ({ data }: { data: object[] }) =>
        data.map((_, index) => ({ id: `card-${index}`, sendAt: SEND_AT })),
      ),
      findMany: vi.fn().mockResolvedValue([{ id: 'card-1', sendAt: SEND_AT }]),
      findFirst: vi.fn().mockResolvedValue({ ...cardRow(), link: linkRow() }),
      deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
    },
  };
  const links = {
    findByUsers: vi.fn().mockResolvedValue([linkRow()]),
    isLive: vi.fn().mockResolvedValue(live),
    findByUser: vi.fn().mockResolvedValue(live ? linkRow() : null),
  };
  const outbox = { sendDraft: vi.fn() };
  const queue = { send: vi.fn() };
  const service = new TelegramCardsService(
    db as never,
    { enabled } as never,
    new TelegramCardBuilders(),
    links as never,
    queue as never,
    outbox as never,
  );
  return { service, db, queue, outbox };
}

describe('TelegramCardsService.showDraft', () => {
  it('shows the growing message in the chat of the person', async () => {
    const { service, outbox } = setup();
    await service.showDraft('user-1', 7, 'Думаю...');
    expect(outbox.sendDraft).toHaveBeenCalledExactlyOnceWith({
      chatId: Number(linkRow().chatId),
      draftId: 7,
      text: 'Думаю...',
    });
  });

  it.each([{ enabled: false }, { live: false }])(
    'is silent: %j',
    async (options) => {
      const { service, outbox } = setup(options);
      await service.showDraft('user-1', 7, 'Думаю...');
      expect(outbox.sendDraft).not.toHaveBeenCalled();
    },
  );
});

describe('TelegramCardsService', () => {
  it('gives live links by user', async () => {
    await expect(setup().service.liveLinks(['user-1'])).resolves.toEqual(
      new Map([['user-1', { linkId: 'link-1', userId: 'user-1' }]]),
    );
  });

  it('creates rows with their jobs in one transaction, in the order of the keys', async () => {
    const { service, db, queue } = setup();
    await expect(
      service.create([draft('b'), draft('a')], db as never),
    ).resolves.toBe(2);
    expect(db.telegramCard.createManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [draft('a'), draft('b')],
        skipDuplicates: true,
      }),
    );
    expect(queue.send).toHaveBeenCalledExactlyOnceWith(
      [
        { data: { cardId: 'card-0' }, startAfter: SEND_AT },
        { data: { cardId: 'card-1' }, startAfter: SEND_AT },
      ],
      db,
    );
  });

  it('counts only new cards: a repeated key makes neither a row nor a job', async () => {
    const { service, db, queue } = setup();
    db.telegramCard.createManyAndReturn.mockResolvedValue([]);
    await expect(service.create([draft('a')], db as never)).resolves.toBe(0);
    expect(queue.send).toHaveBeenCalledWith([], db);
  });

  it('skips a link disconnected meanwhile instead of failing the owner', async () => {
    const { service, db } = setup();
    await expect(
      service.create([draft('a', 'gone')], db as never),
    ).resolves.toBe(0);
    expect(db.telegramCard.createManyAndReturn).not.toHaveBeenCalled();
  });

  it('queues the open cards of a booking', async () => {
    const { service, db, queue } = setup();
    await service.refreshBooking('booking-1', db as never);
    expect(queue.send).toHaveBeenCalledExactlyOnceWith(
      [{ data: { cardId: 'card-1' }, startAfter: SEND_AT }],
      db,
    );
  });

  it('gives the own card and draws it again by force', async () => {
    const { service, db, queue } = setup();
    await expect(service.findOwn('card-1', 'user-1')).resolves.toEqual(
      cardRow(),
    );
    expect(db.telegramCard.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'card-1',
      link: { userId: 'user-1' },
    });
    await service.refreshOwn('card-1', 'user-1');
    expect(queue.send).toHaveBeenCalledExactlyOnceWith([
      { data: { cardId: 'card-1', force: true } },
    ]);
  });

  it('has no card behind a dead link', async () => {
    const { service, queue } = setup({ live: false });
    await expect(service.findOwn('card-1', 'user-1')).resolves.toBeNull();
    await expect(service.refreshOwn('card-1', 'user-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(queue.send).not.toHaveBeenCalled();
  });

  it('does nothing while the feature is off', async () => {
    const { service, db, queue } = setup({ enabled: false });
    await expect(service.liveLinks(['user-1'])).resolves.toEqual(new Map());
    await expect(service.create([draft('a')], db as never)).resolves.toBe(0);
    await service.refreshBooking('booking-1', db as never);
    await expect(service.findOwn('card-1', 'user-1')).resolves.toBeNull();
    expect(queue.send).not.toHaveBeenCalled();
  });

  it('takes one builder per kind', () => {
    const { service } = setup();
    const builder = { build: vi.fn() };
    service.registerBuilder(TelegramCardKind.NOTICE, builder);
    expect(() =>
      service.registerBuilder(TelegramCardKind.NOTICE, builder),
    ).toThrow('already has a builder');
  });

  it('deletes cards older than 14 days', async () => {
    const { service, db } = setup();
    await expect(
      service.deleteOld(new Date('2026-12-24T12:00:00Z')),
    ).resolves.toBe(2);
    expect(db.telegramCard.deleteMany).toHaveBeenCalledWith({
      where: { createdAt: { lt: new Date('2026-12-10T12:00:00Z') } },
    });
  });
});
