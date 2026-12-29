import { Logger } from '@nestjs/common';
import { TelegramCard, TelegramCardStatus } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { TelegramCardKind } from '../enums/telegram-card-kind.enum.js';
import { TelegramOutboxStatus } from '../enums/telegram-outbox-status.enum.js';
import { TelegramCardBuilder } from '../interfaces/telegram-card-builder.interface.js';
import { TelegramOutboxAnswer } from '../interfaces/telegram-outbox-answer.type.js';
import { TelegramScreen } from '../interfaces/telegram-screen.type.js';
import { cardRow, linkRow, NOW } from '../testing/telegram-rows.js';
import { TelegramCardBuilders } from './telegram-card-builders.service.js';
import { TelegramCardSender } from './telegram-card-sender.service.js';

const screen = (version = '1'): TelegramScreen => ({
  kind: 'card',
  data: {
    id: 'card-1',
    version,
    text: {
      tone: 'wait',
      title: 'Новая заявка',
      subject: null,
      when: null,
      changes: [],
      lines: [],
      quote: null,
      place: null,
    },
    actions: ['confirm'],
    phoneUnverified: false,
    url: null,
    supportUrl: null,
    freed: null,
    links: [],
    opens: null,
  },
});

function setup(
  options: {
    card?: Partial<TelegramCard> | null;
    live?: boolean;
    blocked?: boolean;
    builder?: Partial<TelegramCardBuilder>;
    answer?: TelegramOutboxAnswer;
  } = {},
) {
  const card = options.card === null ? null : cardRow(options.card);
  const telegramCard = {
    findFirst: vi.fn(async () => card && { ...card, link: linkRow() }),
    count: vi.fn(async () => 1),
    updateMany: vi.fn(async ({ data }: { data: Partial<TelegramCard> }) =>
      Object.assign(card!, data),
    ),
  };
  const links = {
    isLive: vi.fn().mockResolvedValue(options.live ?? true),
    remove: vi.fn(),
  };
  const outbox = {
    send: vi
      .fn()
      .mockResolvedValue(
        options.answer ?? { status: TelegramOutboxStatus.SENT, messageId: 9 },
      ),
  };
  const builder = {
    build: vi.fn().mockResolvedValue(screen()),
    ...options.builder,
  };
  const builders = new TelegramCardBuilders();
  builders.register(TelegramCardKind.NOTICE, builder);
  const sender = new TelegramCardSender(
    testDb({ telegramCard }),
    links as never,
    { isBrandBlocked: async () => options.blocked ?? false } as never,
    builders,
    outbox as never,
  );
  return { sender, card, telegramCard, links, outbox, builder };
}

const JOB = { cardId: 'card-1' };

describe('TelegramCardSender', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('sends a new card and remembers the message', async () => {
    const { sender, card, outbox, builder } = setup({ card: { silent: true } });
    await expect(sender.process(JOB, NOW)).resolves.toBeNull();
    expect(outbox.send).toHaveBeenCalledExactlyOnceWith({
      chatId: 100,
      messageId: null,
      silent: true,
      screen: screen(),
    });
    expect(builder.build).toHaveBeenCalledWith(
      expect.not.objectContaining({ link: expect.anything() }),
      'user-1',
      NOW,
    );
    expect(card).toMatchObject({
      messageId: 9,
      status: TelegramCardStatus.SENT,
      sentHash: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it('sends once when a refresh comes before the first job, then only edits', async () => {
    const { sender, outbox, builder } = setup();
    await sender.process({ ...JOB, force: true }, NOW);
    await sender.process(JOB, NOW);
    expect(outbox.send).toHaveBeenCalledOnce();

    builder.build = vi.fn().mockResolvedValue(screen('2'));
    await sender.process(JOB, NOW);
    expect(outbox.send).toHaveBeenLastCalledWith(
      expect.objectContaining({ messageId: 9, screen: screen('2') }),
    );
  });

  it('draws an unchanged card again only when forced', async () => {
    const { sender, outbox } = setup();
    await sender.process(JOB, NOW);
    await sender.process({ ...JOB, force: true }, NOW);
    expect(outbox.send).toHaveBeenCalledTimes(2);
    expect(outbox.send.mock.calls[1][0].messageId).toBe(9);
  });

  it('waits for the time of the card', async () => {
    const { sender, outbox } = setup({
      card: { sendAt: new Date(NOW.getTime() + 1500) },
    });
    await expect(sender.process(JOB, NOW)).resolves.toBe(2);
    expect(outbox.send).not.toHaveBeenCalled();
  });

  it.each([
    ['late', { card: { expiresAt: new Date(NOW.getTime() - 1) } }],
    ['of a dead link', { live: false }],
    ['of a closed business', { blocked: true }],
    [
      'with nothing to show',
      { builder: { build: vi.fn().mockResolvedValue(null) } },
    ],
  ])('closes a card %s that was not sent', async (_, options) => {
    const { sender, card, outbox } = setup(options);
    await expect(sender.process(JOB, NOW)).resolves.toBeNull();
    expect(outbox.send).not.toHaveBeenCalled();
    expect(card!.status).toBe(TelegramCardStatus.CLOSED);
  });

  it.each([
    ['of a dead link', { live: false }],
    ['of a closed business', { blocked: true }],
    [
      'with nothing to show',
      { builder: { build: vi.fn().mockResolvedValue(null) } },
    ],
  ])('leaves a sent card %s as it is', async (_, options) => {
    const { sender, outbox, telegramCard } = setup({
      ...options,
      card: { messageId: 9, status: TelegramCardStatus.SENT },
    });
    await sender.process({ ...JOB, force: true }, NOW);
    expect(outbox.send).not.toHaveBeenCalled();
    expect(telegramCard.updateMany).not.toHaveBeenCalled();
  });

  it('takes the client out of an opened card of a dead link, by one last edit', async () => {
    const withdrawn = vi.fn(() => screen());
    const { sender, outbox, builder, card } = setup({
      card: { messageId: 9, status: TelegramCardStatus.SENT },
      live: false,
      builder: { withdrawn },
    });
    await expect(sender.process(JOB, NOW)).resolves.toBeNull();
    expect(builder.build).not.toHaveBeenCalled();
    expect(outbox.send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ messageId: 9, screen: screen() }),
    );
    expect(card!.status).toBe(TelegramCardStatus.CLOSED);
  });

  it('waits with the last edit when Telegram asks to', async () => {
    const { sender, card } = setup({
      card: { messageId: 9, status: TelegramCardStatus.SENT },
      live: false,
      builder: { withdrawn: () => screen() },
      answer: { status: TelegramOutboxStatus.RETRY, after: 5 },
    });
    await expect(sender.process(JOB, NOW)).resolves.toBe(5);
    expect(card!.status).toBe(TelegramCardStatus.SENT);
  });

  it('edits a sent card after its expiry: only the first send has one', async () => {
    const { sender, outbox } = setup({
      card: {
        messageId: 9,
        status: TelegramCardStatus.SENT,
        expiresAt: new Date(NOW.getTime() - 1),
      },
    });
    await sender.process(JOB, NOW);
    expect(outbox.send).toHaveBeenCalledOnce();
  });

  it('sends the notice of the subscription for a closed business', async () => {
    const { sender, outbox } = setup({
      blocked: true,
      builder: { sendsWhenClosed: () => true },
    });
    await sender.process(JOB, NOW);
    expect(outbox.send).toHaveBeenCalledOnce();
  });

  it('does nothing for a card that is gone', async () => {
    const { sender, outbox } = setup({ card: null });
    await expect(sender.process(JOB, NOW)).resolves.toBeNull();
    expect(outbox.send).not.toHaveBeenCalled();
  });

  it('removes the link of a person who blocked the bot', async () => {
    const { sender, links } = setup({
      answer: { status: TelegramOutboxStatus.BLOCKED },
    });
    await sender.process(JOB, NOW);
    expect(links.remove).toHaveBeenCalledExactlyOnceWith('link-1');
  });

  it('closes a card whose message is deleted, and with an error a refused one', async () => {
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const gone = setup({ answer: { status: TelegramOutboxStatus.GONE } });
    await gone.sender.process(JOB, NOW);
    expect(gone.card!.status).toBe(TelegramCardStatus.CLOSED);
    expect(error).not.toHaveBeenCalled();

    const refused = setup({
      answer: { status: TelegramOutboxStatus.REJECTED },
    });
    await refused.sender.process(JOB, NOW);
    expect(refused.card!.status).toBe(TelegramCardStatus.CLOSED);
    expect(error).toHaveBeenCalledExactlyOnceWith(
      'telegram refused a card: cardId=card-1 kind=notice',
    );
  });

  it('keeps a card whose edit is refused: its message is still in the chat', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { sender, card } = setup({
      card: { messageId: 5, status: TelegramCardStatus.SENT },
      answer: { status: TelegramOutboxStatus.REJECTED },
    });
    await sender.process(JOB, NOW);
    expect(card!.status).toBe(TelegramCardStatus.SENT);
  });

  it.each([
    [7.2, 8],
    [0, 1],
    [1e9, 3600],
  ])('puts the job off when Telegram asks for %d s', async (after, seconds) => {
    const { sender, card } = setup({
      answer: { status: TelegramOutboxStatus.RETRY, after },
    });
    await expect(sender.process(JOB, NOW)).resolves.toBe(seconds);
    expect(card!.messageId).toBeNull();
  });

  it('lets the queue repeat a failed call and a kind it does not know', async () => {
    const { sender, outbox, card } = setup();
    outbox.send.mockRejectedValue(new Error('down'));
    await expect(sender.process(JOB, NOW)).rejects.toThrow('down');
    expect(card!.status).toBe(TelegramCardStatus.PENDING);
    await expect(
      setup({ card: { kind: 'new-kind' } }).sender.process(JOB, NOW),
    ).rejects.toThrow('no builder of telegram card kind new-kind');
  });

  describe('news to the previous chat', () => {
    const replaced = {
      chatId: 100,
      account: '@olga_new',
      url: 'https://klendo.by/app',
      until: '2026-12-25T12:00:00.000Z',
    };

    it('carries its own chat and text', async () => {
      const { sender, outbox, telegramCard } = setup();
      await expect(sender.process({ replaced }, NOW)).resolves.toBeNull();
      expect(outbox.send).toHaveBeenCalledExactlyOnceWith({
        chatId: 100,
        messageId: null,
        silent: false,
        screen: {
          kind: 'replaced',
          data: { account: '@olga_new', url: 'https://klendo.by/app' },
        },
      });
      expect(telegramCard.findFirst).not.toHaveBeenCalled();
    });

    it('waits when asked and is dropped a day later', async () => {
      const { sender, outbox } = setup({
        answer: { status: TelegramOutboxStatus.RETRY, after: 5 },
      });
      await expect(sender.process({ replaced }, NOW)).resolves.toBe(5);
      await expect(
        sender.process({ replaced }, new Date('2026-12-25T12:00:01Z')),
      ).resolves.toBeNull();
      expect(outbox.send).toHaveBeenCalledOnce();
    });
  });
});
