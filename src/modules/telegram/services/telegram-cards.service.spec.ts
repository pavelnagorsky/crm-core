import { NotFoundException } from '@nestjs/common';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { TelegramCardStatus } from '@prisma/client';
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
    $transaction: vi.fn((run: (tx: unknown) => unknown): unknown => run(db)),
    telegramLink: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    $queryRaw: vi.fn().mockResolvedValue([{ id: 'link-1' }]),
    telegramCard: {
      createManyAndReturn: vi.fn(async ({ data }: { data: object[] }) =>
        data.map((_, index) => ({ id: `card-${index}`, sendAt: SEND_AT })),
      ),
      findMany: vi.fn().mockResolvedValue([{ id: 'card-1', sendAt: SEND_AT }]),
      findFirst: vi.fn().mockResolvedValue({ ...cardRow(), link: linkRow() }),
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn().mockResolvedValue({ id: 'opened', sendAt: SEND_AT }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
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
    testDb(db),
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

describe('TelegramCardsService: opened cards', () => {
  const opened = { ...draft(null), kind: TelegramCardKind.BOOKING };

  it('takes the place of the previous card of the message', async () => {
    const { service, db, queue } = setup();
    await service.open(opened, 7);
    expect(db.telegramCard.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { linkId: 'link-1', messageId: 7, status: { not: 'CLOSED' } },
      data: { status: 'CLOSED' },
    });
    expect(db.telegramCard.create.mock.calls[0][0].data).toEqual({
      ...opened,
      id: expect.any(String) as string,
      messageId: 7,
    });
    expect(queue.send).toHaveBeenCalledExactlyOnceWith([
      { data: { cardId: 'opened' }, startAfter: SEND_AT },
    ]);
  });

  it('comes as a new message without a place and when the message holds a sent card', async () => {
    const alone = setup();
    await alone.service.open(opened, null);
    const taken = setup();
    taken.db.telegramCard.count.mockResolvedValue(1);
    await taken.service.open(opened, 7);
    for (const { db } of [alone, taken]) {
      expect(db.telegramCard.create).not.toHaveBeenCalled();
      expect(db.telegramCard.updateMany).not.toHaveBeenCalled();
      expect(db.telegramCard.createManyAndReturn).toHaveBeenCalledOnce();
    }
  });

  it('is not opened for a link disconnected meanwhile', async () => {
    const { service, db, queue } = setup();
    db.telegramLink.updateMany.mockResolvedValue({ count: 0 });
    await service.open(opened, 7);
    expect(db.telegramCard.create).not.toHaveBeenCalled();
    expect(queue.send).not.toHaveBeenCalled();
  });

  it('closes the own opened card, never a card sent to the person', async () => {
    const { service, db } = setup();
    await expect(service.closeOwn('card-1', 'user-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    db.telegramCard.findFirst.mockResolvedValue({
      ...cardRow({ kind: TelegramCardKind.CLIENT }),
      link: linkRow(),
    });
    await service.closeOwn('card-1', 'user-1');
    expect(db.telegramCard.updateMany).toHaveBeenCalledOnce();
  });

  it('an opened card the message does not show any more is not found, a notice is', async () => {
    const { service, db, queue } = setup();
    const closed = { status: TelegramCardStatus.CLOSED };
    db.telegramCard.findFirst.mockResolvedValue({
      ...cardRow({ ...closed, kind: TelegramCardKind.BOOKING }),
      link: linkRow(),
    });
    await expect(service.findOwn('card-1', 'user-1')).resolves.toBeNull();
    await expect(service.refreshOwn('card-1', 'user-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    // «‹ К расписанию» pressed twice.
    await service.closeOwn('card-1', 'user-1');
    expect(queue.send).not.toHaveBeenCalled();
    db.telegramCard.findFirst.mockResolvedValue({
      ...cardRow(closed),
      link: linkRow(),
    });
    await expect(service.findOwn('card-1', 'user-1')).resolves.toMatchObject(
      closed,
    );
  });

  it('draws the cards with clients again and remembers the access they are drawn by', async () => {
    const { service, db, queue } = setup();
    await service.refreshClients('link-1', 'hash');
    expect(queue.send).toHaveBeenCalledOnce();
    expect(db.telegramLink.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'link-1' },
      data: { accessHash: 'hash' },
    });
  });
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
      inTransaction(db, () => service.create([draft('b'), draft('a')])),
    ).resolves.toBe(2);
    expect(db.telegramCard.createManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [draft('a'), draft('b')],
        skipDuplicates: true,
      }),
    );
    expect(queue.send).toHaveBeenCalledExactlyOnceWith([
      { data: { cardId: 'card-0' }, startAfter: SEND_AT },
      { data: { cardId: 'card-1' }, startAfter: SEND_AT },
    ]);
  });

  it('counts only new cards: a repeated key makes neither a row nor a job', async () => {
    const { service, db, queue } = setup();
    db.telegramCard.createManyAndReturn.mockResolvedValue([]);
    await expect(
      inTransaction(db, () => service.create([draft('a')])),
    ).resolves.toBe(0);
    expect(queue.send).toHaveBeenCalledWith([]);
  });

  it('skips a link disconnected meanwhile instead of failing the owner', async () => {
    const { service, db } = setup();
    await expect(
      inTransaction(db, () => service.create([draft('a', 'gone')])),
    ).resolves.toBe(0);
    expect(db.telegramCard.createManyAndReturn).not.toHaveBeenCalled();
  });

  it('queues the open cards of a booking', async () => {
    const { service, db, queue } = setup();
    await inTransaction(db, () => service.refreshBooking('booking-1'));
    expect(queue.send).toHaveBeenCalledExactlyOnceWith([
      { data: { cardId: 'card-1' }, startAfter: SEND_AT },
    ]);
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
    await expect(
      inTransaction(db, () => service.create([draft('a')])),
    ).resolves.toBe(0);
    await inTransaction(db, () => service.refreshBooking('booking-1'));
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
