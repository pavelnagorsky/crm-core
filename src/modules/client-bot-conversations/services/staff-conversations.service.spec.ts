import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import { ClientBotRegistry } from '../../client-bot/services/client-bot-registry.service.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { conversationTable } from '../testing/conversation-table.js';
import { after, chat, conversation, led, NOON } from '../testing/fixtures.js';
import { StaffConversations } from './staff-conversations.service.js';
import { StaffNames } from './staff-names.service.js';

function setup(rows = [conversation()]) {
  const table = conversationTable(rows);
  let count = 0;
  const messages = {
    queue: vi.fn(
      async (_draft: { payload: unknown }): Promise<string | null> =>
        `message-${++count}`,
    ),
    deliver: vi.fn(async () => undefined),
    isQueued: vi.fn(async () => false),
    find: vi.fn(async () => ({ chatId: 'chat', staffUserId: 'maria' })),
    draftOf: vi.fn((chatId: string, answer: object) => ({
      chatId,
      payload: answer,
    })),
  };
  const registry = { resumeDialog: vi.fn(async () => true) };
  const questions = { drop: vi.fn() };
  const notices = { tellLeader: vi.fn() };
  const service = new StaffConversations(
    table.store,
    messages as unknown as ClientBotMessages,
    registry as unknown as ClientBotRegistry,
    {
      of: async (id: string) => (id === 'maria' ? 'Мария' : 'Анна'),
    } as unknown as StaffNames,
    questions as never,
    table.words as never,
    { findById: async () => chat() } as never,
    { phoneOf: async () => '+375 17 200-00-00' } as never,
    notices as never,
  );
  return { ...table, notices, messages, registry, questions, service };
}

const answer = (userId: string, takeOver = false) => ({
  userId,
  lines: [[{ text: `Ответ ${userId}` }]],
  takeOver,
  locationId: 'loc',
  externalId: 'key',
});

describe('StaffConversations', () => {
  it('two people answer at once: one answer goes, the other hears who was faster', async () => {
    const { service, messages, rows } = setup();
    const results = await Promise.allSettled([
      service.reply(chat(), answer('maria'), NOON),
      service.reply(chat(), answer('anna'), NOON),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    const { reason } = results.find(
      ({ status }) => status === 'rejected',
    ) as PromiseRejectedResult;
    expect(reason).toMatchObject({
      errorCode: ErrorCode.CLIENT_DIALOG_TAKEN.code,
      payload: { by: rows[0].staffUserId === 'maria' ? 'Мария' : 'Анна' },
    });
    expect(messages.queue).toHaveBeenCalledOnce();
    expect(messages.queue.mock.calls[0][0]).toMatchObject({
      staffUserId: rows[0].staffUserId,
      payload: { lines: [[{ text: `Ответ ${rows[0].staffUserId}` }]] },
    });
  });

  it('«Подхватить» in the cabinet answers over the leader', async () => {
    const { service, rows } = setup([led()]);
    await service.reply(chat(), answer('anna', true), after(5));
    expect(rows[0]).toMatchObject({
      staffUserId: 'anna',
      lastStaffAt: after(5),
    });
  });

  it('an answer leaves nothing for the bot and is sent after the commit', async () => {
    const { service, db, messages, questions } = setup();
    await service.reply(chat(), answer('maria'), NOON);
    expect(questions.drop).toHaveBeenCalledWith('chat', db);
    expect(messages.deliver).toHaveBeenCalledWith('message-1');
  });

  it('the salon writes first: the talk starts led', async () => {
    const { service, rows } = setup([]);
    await service.reply(chat(), answer('maria'), NOON);
    expect(rows).toMatchObject([
      { status: 'HUMAN', staffUserId: 'maria', waitingSince: null },
    ]);
  });

  it('nothing goes to a muted person or one who has stopped the bot', async () => {
    const { service, messages } = setup();
    await expect(
      service.reply(chat({ mutedAt: NOON }), answer('maria'), NOON),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.CLIENT_DIALOG_MUTED.code,
    });
    await expect(
      service.reply(chat({ blockedAt: NOON }), answer('maria'), NOON),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.CLIENT_DIALOG_UNREACHABLE.code,
    });
    expect(messages.queue).not.toHaveBeenCalled();
  });

  it('«Вернуть боту» closes the talk and the bot answers what was not', async () => {
    const { service, rows, registry, words, db } = setup([
      led({ waitingSince: after(5) }),
    ]);
    await service.release(rows[0], 'maria', after(10));
    expect(rows[0].status).toBe('CLOSED');
    expect(words.giveBack).toHaveBeenCalledWith(
      expect.objectContaining({ waitingSince: after(5) }),
      after(10),
      db,
    );
    expect(registry.resumeDialog).toHaveBeenCalledWith('chat');
  });

  it('the client hears that nobody has answered when the bot has nothing to answer', async () => {
    const { service, rows, words, messages } = setup([
      led({ waitingSince: after(5) }),
    ]);
    words.giveBack.mockResolvedValue(false);
    await service.release(rows[0], 'maria', after(10));
    expect(JSON.stringify(messages.queue.mock.calls)).toContain(
      'Администратор пока не ответил. Можно позвонить в салон: +375 17 200-00-00',
    );
    expect(messages.deliver).toHaveBeenCalledOnce();
  });

  it('an answered talk goes back without a word', async () => {
    const { service, rows, words, messages } = setup([led()]);
    words.giveBack.mockResolvedValue(false);
    await service.release(rows[0], 'maria', after(10));
    expect(messages.queue).not.toHaveBeenCalled();
  });

  it('a talk taken from a colleague and given back leaves the words of the whole wait', async () => {
    const { service, rows, words } = setup([led({ waitingSince: after(5) })]);
    await service.take(rows[0], 'anna', after(10));
    await service.release(rows[0], 'anna', after(12));
    expect(words.giveBack).toHaveBeenCalledWith(
      expect.objectContaining({ chatId: 'chat', waitingSince: after(5) }),
      after(12),
      expect.anything(),
    );
  });

  it('an answer Telegram has brought twice is sent once', async () => {
    const { service, messages } = setup();
    const written = { ...answer('maria'), externalId: 'telegram:7:42' };
    await service.reply(chat(), written, NOON);
    expect(messages.queue.mock.calls[0][0]).toMatchObject({
      dedupeKey: 'staff-answer:maria:telegram:7:42',
    });
    messages.queue.mockResolvedValue(null);
    await service.reply(chat(), written, after(1));
    expect(messages.deliver).toHaveBeenCalledOnce();
  });

  it('a repeat of a taken answer is no conflict', async () => {
    const { service, messages } = setup([led()]);
    messages.isQueued.mockResolvedValue(true);
    await service.reply(chat(), answer('anna'), after(5));
    expect(messages.queue).not.toHaveBeenCalled();
  });

  it('an answer that was not delivered: the client waits again, the person hears it once', async () => {
    const { service, rows, notices } = setup([led()]);
    await service.undelivered('message', after(30));
    await service.undelivered('message', after(31));
    expect(rows[0]).toMatchObject({
      status: 'HUMAN',
      staffUserId: 'maria',
      waitingSince: after(30),
    });
    expect(notices.tellLeader).toHaveBeenCalledOnce();
  });

  it('an answer that was not delivered changes nothing after a colleague has taken the talk', async () => {
    const { service, rows, notices } = setup([led({ staffUserId: 'anna' })]);
    await service.undelivered('message', after(30));
    expect(rows[0].waitingSince).toBeNull();
    expect(notices.tellLeader).not.toHaveBeenCalled();
  });

  it('nobody gives back or closes the talk of another person', async () => {
    const { service, rows, registry } = setup([led()]);
    for (const act of ['release', 'close'] as const)
      await expect(
        service[act](rows[0], 'anna', after(5)),
      ).rejects.toMatchObject({
        errorCode: ErrorCode.CLIENT_DIALOG_TAKEN.code,
      });
    expect(rows[0].status).toBe('HUMAN');
    expect(registry.resumeDialog).not.toHaveBeenCalled();
  });

  it('a late «Подхватить» of a closed question changes nothing', async () => {
    const { service, rows } = setup([
      conversation({ status: 'CLOSED', closedAt: NOON }),
    ]);
    await service.take(rows[0], 'maria', after(5));
    expect(rows[0]).toMatchObject({ status: 'CLOSED', version: 0 });
  });
});
