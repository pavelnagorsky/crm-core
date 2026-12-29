import { ClientBotMessageStatus } from '@prisma/client';
import { addMinutes, addSeconds, subMinutes, subSeconds } from 'date-fns';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { ClientBotMessageKind } from '../enums/client-bot-message-kind.enum.js';
import { ClientBotSendStatus } from '../enums/client-bot-send-status.enum.js';
import { ClientBotMessageFailed } from '../events/client-bot.events.js';
import { clientScreen } from '../rules/client-screen.js';
import { ClientBotSender } from './client-bot-sender.service.js';

const NOW = new Date('2026-12-30T09:00:00Z');
const { PENDING, SENDING, SENT, FAILED } = ClientBotMessageStatus;

describe('ClientBotSender', () => {
  const chat = {
    telegramUserId: 7n,
    blockedAt: null as Date | null,
    bot: {
      id: 'bot',
      status: 'ACTIVE',
      brokenAt: null as Date | null,
      stoppedAt: null as Date | null,
    },
  };
  const row = {
    id: 'message',
    chatId: 'chat',
    kind: 'BOOKED',
    status: PENDING as ClientBotMessageStatus,
    telegramMessageId: null as number | null,
    sentHash: null as string | null,
    text: null as string | null,
    silent: false,
    claimedAt: null as Date | null,
    busySince: null as Date | null,
    expiresAt: null as Date | null,
    bookingId: 'booking',
    sendAt: NOW,
    chat,
  };
  /** Already in the chat with other words. */
  const EDIT = { telegramMessageId: 55, sentHash: 'old', status: PENDING };

  let message = { ...row };
  const clientBotMessage = {
    updateMany: vi.fn(
      async ({ where, data }: { where: object; data: Partial<typeof row> }) => {
        if (!matches(message, where)) return { count: 0 };
        Object.assign(message, data);
        return { count: 1 };
      },
    ),
    findUnique: async () => ({ ...message }),
    findFirst: async ({ where }: { where: object }) =>
      matches(message, where) ? { ...message } : null,
  };
  const clientBotChat = {
    updateMany: vi.fn(),
    findUniqueOrThrow: async () => ({ bot: { brandId: 'brand' } }),
  };
  const tx = { clientBotMessage, clientBotChat };
  const db = { ...tx, $transaction: (act: (db: object) => unknown) => act(tx) };
  const build = vi.fn();
  const delivered = vi.fn();
  const telegram = { send: vi.fn() };
  const health = { renewToken: vi.fn() };
  const publisher = { publish: vi.fn() };
  const sender = new ClientBotSender(
    testDb(db),
    {
      builderOf: (kind: string) => ({
        isNotice: kind === 'BOOKED',
        tellsFailure: kind === 'STAFF_ANSWER',
        build,
        delivered,
      }),
    } as never,
    { of: () => ({ id: 'bot' }) } as never,
    telegram as never,
    health as never,
    publisher as never,
  );
  const failures = () =>
    publisher.publish.mock.calls.filter(
      ([event]) => event === ClientBotMessageFailed,
    ).length;

  beforeEach(() => {
    vi.resetAllMocks();
    message = { ...row };
    build.mockResolvedValue(clientScreen({ lines: ['Вы записаны.'] }));
    telegram.send.mockResolvedValue({
      status: ClientBotSendStatus.SENT,
      messageId: 55,
    });
  });

  it.each([
    ['STAFF_ANSWER', 1],
    ['ANSWER', 0],
  ])('a lost %s is told about: %s', async (kind, failed) => {
    message = { ...row, kind };
    telegram.send.mockResolvedValue({ status: ClientBotSendStatus.REJECTED });
    await sender.process('message', NOW);
    expect(failures()).toBe(failed);
  });

  it('goes another way after half an hour of short refusals', async () => {
    telegram.send.mockResolvedValue({
      status: ClientBotSendStatus.RETRY,
      after: 60,
    });
    let minute = 0;
    while (message.status !== FAILED && minute < 60)
      await sender.process('message', addMinutes(NOW, minute++));
    expect(minute).toBe(31);
    expect(publisher.publish).toHaveBeenCalledOnce();
  });

  describe('answers of Telegram', () => {
    const { BLOCKED, GONE, REJECTED, RETRY, UNAUTHORIZED } =
      ClientBotSendStatus;
    const sent = { status: ClientBotSendStatus.SENT, messageId: 55 };
    const busy = { status: RETRY, after: 30 };

    it.each([
      // answer, the new token is taken, left as, run again after, told as failed
      [sent, false, SENT, null, 0],
      [{ status: BLOCKED }, false, FAILED, null, 1],
      [{ status: GONE }, false, FAILED, null, 1],
      [{ status: REJECTED }, false, FAILED, null, 1],
      [busy, false, PENDING, 30, 0],
      [{ status: UNAUTHORIZED }, true, PENDING, 1, 0],
      [{ status: UNAUTHORIZED }, false, FAILED, null, 1],
    ])(
      'a new message: %o, token renewed: %s',
      async (answer, renewed, status, again, failed) => {
        telegram.send.mockResolvedValue(answer);
        health.renewToken.mockResolvedValue(renewed);
        expect(await sender.process('message', NOW)).toBe(again);
        expect(message.status).toBe(status);
        expect(failures()).toBe(failed);
      },
    );

    it.each([
      // answer, the new token is taken, left as, run again after, message in the chat
      [sent, false, SENT, null, 55],
      [{ status: BLOCKED }, false, SENT, null, 55],
      [{ status: GONE }, false, PENDING, 1, null],
      [{ status: REJECTED }, false, SENT, null, 55],
      [busy, false, PENDING, 30, 55],
      [{ status: UNAUTHORIZED }, true, PENDING, 1, 55],
      [{ status: UNAUTHORIZED }, false, SENT, null, 55],
    ])(
      'an edit is never a failure: %o, token renewed: %s',
      async (answer, renewed, status, again, telegramMessageId) => {
        message = { ...row, ...EDIT };
        telegram.send.mockResolvedValue(answer);
        health.renewToken.mockResolvedValue(renewed);
        expect(await sender.process('message', NOW)).toBe(again);
        expect(message).toMatchObject({ status, telegramMessageId });
        expect(failures()).toBe(0);
      },
    );

    it('remembers that the person has blocked the bot', async () => {
      telegram.send.mockResolvedValue({ status: BLOCKED });
      await sender.process('message', NOW);
      expect(clientBotChat.updateMany).toHaveBeenCalledWith({
        where: { id: 'chat', blockedAt: null },
        data: { blockedAt: NOW },
      });
    });
  });

  it('keeps what was said and does not send the same words again', async () => {
    await sender.process('message', NOW);
    expect(message.text).toBe('Вы записаны.');
    expect(delivered).toHaveBeenCalledOnce();
    message.status = PENDING;
    await sender.process('message', NOW);
    expect(telegram.send).toHaveBeenCalledOnce();
    expect(message.status).toBe(SENT);
  });

  it('a refresh asked for while sending is done after it', async () => {
    message = { ...row, ...EDIT };
    telegram.send.mockImplementationOnce(async () => {
      Object.assign(message, { status: PENDING, claimedAt: null });
      return { status: ClientBotSendStatus.SENT, messageId: 55 };
    });
    await sender.process('message', NOW);
    expect(message.status).toBe(PENDING);

    build.mockResolvedValue(clientScreen({ lines: ['Запись отменена.'] }));
    await sender.process('message', NOW);
    expect(message).toMatchObject({ status: SENT, text: 'Запись отменена.' });
    expect(telegram.send).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['is left to its sender', subSeconds(NOW, 59), 60, 0],
    ['is taken over when stale', subSeconds(NOW, 61), null, 1],
  ])('a claimed message %s', async (_, claimedAt, again, calls) => {
    message = { ...row, status: SENDING, claimedAt };
    expect(await sender.process('message', NOW)).toBe(again);
    expect(telegram.send).toHaveBeenCalledTimes(calls);
  });

  it('waits for its time', async () => {
    message = { ...row, sendAt: addSeconds(NOW, 90) };
    expect(await sender.process('message', NOW)).toBe(90);
    expect(telegram.send).not.toHaveBeenCalled();
  });

  it('a late notice is told as failed once', async () => {
    message = { ...row, expiresAt: subMinutes(NOW, 1) };
    await sender.process('message', NOW);
    await sender.process('message', NOW);
    await sender.giveUp('message');
    expect(message.status).toBe(FAILED);
    expect(telegram.send).not.toHaveBeenCalled();
    expect(failures()).toBe(1);
  });

  const { MOVED, FAREWELL, NOT_WORKING } = ClientBotMessageKind;
  it.each([
    // chat, bot, kind, sent, told as failed
    ['a blocked chat', { blockedAt: NOW }, {}, 'BOOKED', false, 1],
    ['a broken bot', {}, { brokenAt: NOW }, 'BOOKED', false, 1],
    ['a replaced bot', {}, { status: 'REPLACED' }, 'BOOKED', false, 1],
    ['a replaced bot', {}, { status: 'REPLACED' }, NOT_WORKING, false, 0],
    ['a replaced bot', {}, { status: 'REPLACED' }, MOVED, true, 0],
    ['a replaced bot', {}, { status: 'REPLACED' }, FAREWELL, true, 0],
    ['a bot not opened yet', {}, { status: 'TESTING' }, 'BOOKED', false, 1],
    ['a bot not opened yet', {}, { status: 'TESTING' }, NOT_WORKING, true, 0],
    ['a stopped bot', {}, { stoppedAt: NOW }, NOT_WORKING, true, 0],
  ])(
    '%s: %o %o, %s is sent: %s',
    async (_, inChat, inBot, kind, isSent, failed) => {
      message = {
        ...row,
        kind,
        chat: { ...chat, ...inChat, bot: { ...chat.bot, ...inBot } },
      };
      await sender.process('message', NOW);
      expect(telegram.send).toHaveBeenCalledTimes(isSent ? 1 : 0);
      expect(message.status).toBe(isSent ? SENT : FAILED);
      expect(failures()).toBe(failed);
    },
  );

  it('nothing to say is not a failure', async () => {
    build.mockResolvedValue(null);
    await sender.process('message', NOW);
    expect(message.status).toBe(FAILED);
    expect(failures()).toBe(0);
  });

  it.each([
    ['a new one goes another way', {}, FAILED, 1],
    ['one in the chat stays there', EDIT, SENT, 0],
  ])('given up after an error: %s', async (_, over, status, failed) => {
    message = { ...row, ...over };
    telegram.send.mockRejectedValue(new Error('client bot answered 502'));
    await expect(sender.process('message', NOW)).rejects.toThrow('502');
    expect(message.status).toBe(PENDING);
    await sender.giveUp('message');
    expect(message.status).toBe(status);
    expect(failures()).toBe(failed);
  });
});

/** The part of Prisma `where` the sender uses. */
function matches(row: object, where: object): boolean {
  return Object.entries(where).every(([field, expected]) => {
    if (field === 'OR')
      return (expected as object[]).some((one) => matches(row, one));
    const value = (row as Record<string, unknown>)[field];
    if (expected instanceof Date)
      return value instanceof Date && value.getTime() === expected.getTime();
    if (typeof expected !== 'object' || expected === null)
      return value === expected;
    const { lt, lte } = expected as { lt?: Date; lte?: Date };
    return (
      value instanceof Date && (!lt || value < lt) && (!lte || value <= lte)
    );
  });
}
