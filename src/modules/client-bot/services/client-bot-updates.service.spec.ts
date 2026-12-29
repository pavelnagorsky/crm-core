import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { OLD_BUTTON } from '../constants/client-bot.constants.js';
import { ClientBotEventType } from '../enums/client-bot-event-type.enum.js';
import { ClientBotPressOrigin } from '../enums/client-bot-press-origin.enum.js';
import { ClientBotEvent } from '../interfaces/client-bot-update.interface.js';
import { ClientBotRegistry } from './client-bot-registry.service.js';
import { ClientBotUpdates } from './client-bot-updates.service.js';

const NOW = new Date('2026-12-30T09:00:00Z');
const text: ClientBotEvent = {
  type: ClientBotEventType.TEXT,
  text: 'Привет',
  messageId: 5,
};
const button = (
  press: Extract<ClientBotEvent, { type: ClientBotEventType.PRESS }>['press'],
): ClientBotEvent => ({
  type: ClientBotEventType.PRESS,
  press,
  from: ClientBotPressOrigin.BUTTON,
  messageId: 7,
});

describe('ClientBotUpdates', () => {
  const db = {
    clientBot: { findUnique: vi.fn() },
    clientBotMessage: {
      createManyAndReturn: vi.fn(),
      deleteMany: vi.fn(),
      updateMany: vi.fn(),
      updateManyAndReturn: vi.fn(),
      count: vi.fn(),
    },
  };
  const chats = {
    open: vi.fn(),
    setBlocked: vi.fn(),
    forgetQuestion: vi.fn(),
    forgetName: vi.fn(),
  };
  const messages = {
    send: vi.fn(),
    choiceOf: vi.fn(),
    findByTelegram: vi.fn(),
  };
  const people = { findByTelegram: vi.fn() };
  const access = { userAccess: vi.fn() };
  const visits = {
    keys: ['press:confirm', 'choice:times', 'text'] as const,
    handle: vi.fn(),
  };
  const own = {
    keys: ['press:bookings'] as const,
    worksWhenClosed: true,
    handle: vi.fn(),
  };
  const registry = new ClientBotRegistry();
  registry.addHandler(visits);
  registry.addHandler(own);
  const updates = new ClientBotUpdates(
    testDb(db),
    chats as never,
    messages as never,
    registry,
    people as never,
    access as never,
  );
  const take = (event: ClientBotEvent) =>
    updates.take(
      { botId: 'bot', person: { telegramUserId: 7n, name: 'Анна' }, event },
      NOW,
    );
  const inBot = (status: string, stoppedAt: Date | null = null) =>
    chats.open.mockResolvedValue({
      id: 'chat',
      telegramUserId: 7n,
      bot: { id: 'bot', brandId: 'brand', status, stoppedAt },
    });

  beforeEach(() => {
    vi.resetAllMocks();
    db.clientBot.findUnique.mockResolvedValue({ id: 'bot' });
    db.clientBotMessage.createManyAndReturn.mockResolvedValue([{ id: 'in' }]);
    db.clientBotMessage.updateManyAndReturn.mockResolvedValue([]);
    db.clientBotMessage.count.mockResolvedValue(0);
    messages.findByTelegram.mockResolvedValue({ id: 'pressed' });
    visits.handle.mockResolvedValue(null);
    own.handle.mockResolvedValue(null);
    inBot('ACTIVE');
  });

  it('gives a message to its handler', async () => {
    await take(text);
    expect(visits.handle).toHaveBeenCalledWith(
      expect.objectContaining({
        receivedId: 'in',
        pressedId: null,
        isTest: false,
      }),
    );
  });

  it('answers a repeated message once', async () => {
    db.clientBotMessage.createManyAndReturn.mockResolvedValue([]);
    await expect(take(text)).resolves.toBeNull();
    expect(visits.handle).not.toHaveBeenCalled();
  });

  it('takes again a message that a crash left unanswered, and only it', async () => {
    db.clientBotMessage.createManyAndReturn.mockResolvedValue([]);
    db.clientBotMessage.count.mockResolvedValue(1);
    await expect(take(text)).rejects.toThrow('Service Unavailable');
    expect(visits.handle).not.toHaveBeenCalled();

    db.clientBotMessage.updateManyAndReturn.mockResolvedValue([{ id: 'left' }]);
    await take(text);
    expect(visits.handle).toHaveBeenCalledWith(
      expect.objectContaining({ receivedId: 'left' }),
    );
    expect(db.clientBotMessage.updateMany).toHaveBeenCalledWith({
      where: { id: 'left' },
      data: { claimedAt: null },
    });
  });

  it('forgets a message it failed to answer: the next try is not a repeat', async () => {
    visits.handle.mockRejectedValue(new Error('down'));
    await expect(take(text)).rejects.toThrow('down');
    expect(db.clientBotMessage.deleteMany).toHaveBeenCalledWith({
      where: { id: 'in' },
    });
  });

  it('gives a press with our message under it, and keeps no row of it', async () => {
    await take(button({ do: 'confirm', id: 'draft' }));
    expect(visits.handle).toHaveBeenCalledWith(
      expect.objectContaining({ receivedId: null, pressedId: 'pressed' }),
    );
    expect(db.clientBotMessage.createManyAndReturn).not.toHaveBeenCalled();
  });

  it('finds the owner of a numbered button by its value', async () => {
    const press = { do: 'choice', id: 'message', index: 1 } as const;
    messages.choiceOf.mockResolvedValue({ do: 'times' });
    await take(button(press));
    expect(messages.choiceOf).toHaveBeenCalledWith('chat', press);
    expect(visits.handle).toHaveBeenCalledWith(
      expect.objectContaining({
        pressedId: 'message',
        choice: { do: 'times' },
      }),
    );
  });

  it('calls an old button old', async () => {
    messages.choiceOf.mockResolvedValue(null);
    await expect(
      take(button({ do: 'choice', id: 'message', index: 1 })),
    ).resolves.toBe(OLD_BUTTON);
    expect(visits.handle).not.toHaveBeenCalled();
  });

  it.each([
    ['paused', 'PAUSED', null, 'NOT_WORKING'],
    ['stopped by Klendo', 'ACTIVE', NOW, 'NOT_WORKING'],
    ['replaced', 'REPLACED', null, 'MOVED'],
    ['not opened yet', 'TESTING', null, 'NOT_WORKING'],
  ])('books nothing in a bot %s', async (_, status, stoppedAt, kind) => {
    inBot(status, stoppedAt);
    await take(button({ do: 'confirm', id: 'draft' }));
    expect(visits.handle).not.toHaveBeenCalled();
    expect(messages.send).toHaveBeenCalledWith({ chatId: 'chat', kind });
  });

  it.each([
    ['PAUSED', null, true],
    ['ACTIVE', NOW, true],
    ['REPLACED', null, false],
    ['TESTING', null, false],
  ])(
    'own bookings in a bot %s, stopped at %s: %s',
    async (status, stoppedAt, isAnswered) => {
      inBot(status, stoppedAt);
      await take(button({ do: 'bookings' }));
      expect(own.handle).toHaveBeenCalledTimes(isAnswered ? 1 : 0);
    },
  );

  it('lets the team of this business try the bot', async () => {
    inBot('TESTING');
    people.findByTelegram.mockResolvedValue({ userId: 'user' });
    const memberOf = (brandId: string) => ({
      brandMemberships: [],
      locationMemberships: [{ brandId }],
    });
    access.userAccess.mockResolvedValue(memberOf('other'));
    await take(text);
    expect(visits.handle).not.toHaveBeenCalled();
    access.userAccess.mockResolvedValue(memberOf('brand'));
    await take(text);
    expect(visits.handle).toHaveBeenCalledWith(
      expect.objectContaining({ isTest: true }),
    );
  });

  it('notes that the person has blocked the bot', async () => {
    await take({ type: ClientBotEventType.BLOCKED });
    expect(chats.setBlocked).toHaveBeenCalledWith('bot', 7n, NOW);
    expect(chats.open).not.toHaveBeenCalled();
  });

  it('gives the next text back to the bot when another button follows «Администратор»', async () => {
    const waits = () => {
      inBot('ACTIVE');
      chats.open.mockResolvedValue({
        id: 'chat',
        telegramUserId: 7n,
        asksAdminAt: NOW,
        bot: { id: 'bot', brandId: 'brand', status: 'ACTIVE', stoppedAt: null },
      });
    };
    waits();
    await take(text);
    await take(button({ do: 'admin' }));
    expect(chats.forgetQuestion).not.toHaveBeenCalled();
    waits();
    await take(button({ do: 'bookings' }));
    expect(chats.forgetQuestion).toHaveBeenCalledWith('chat');
  });

  it('waits for a name until another button', async () => {
    chats.open.mockImplementation(async () => ({
      id: 'chat',
      telegramUserId: 7n,
      namesDraftId: 'draft',
      bot: { id: 'bot', brandId: 'brand', status: 'ACTIVE', stoppedAt: null },
    }));
    await take(text);
    expect(chats.forgetName).not.toHaveBeenCalled();
    await take(button({ do: 'bookings' }));
    expect(chats.forgetName).toHaveBeenCalledWith('chat');
  });
});
