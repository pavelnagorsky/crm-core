import { ClientBotConversation } from '@prisma/client';
import { AppRole } from '../../../shared/enums/app-role.enum.js';
import { conversationTable } from '../testing/conversation-table.js';
import { after, chat, conversation, led, NOON } from '../testing/fixtures.js';
import { ConversationTimers } from './conversation-timers.service.js';

function setup(
  row: ClientBotConversation,
  isBlocked = false,
  mutedAt: Date | null = null,
) {
  const table = conversationTable([row]);
  const notices = { tellTeam: vi.fn(async () => undefined) };
  const messages = {
    queue: vi.fn(async (_draft: unknown) => 'message'),
    deliver: vi.fn(async () => undefined),
  };
  const registry = { resumeDialog: vi.fn(async () => true) };
  const service = new ConversationTimers(
    {} as never,
    table.timers as never,
    table.store,
    table.schedules as never,
    notices as never,
    { findById: async () => chat({ mutedAt }) } as never,
    messages as never,
    registry as never,
    { phoneOf: async () => '+375 17 200-00-00' } as never,
    { isBrandBlocked: async () => isBlocked } as never,
    { enabled: true } as never,
    table.words as never,
    { get: () => ({ role: AppRole.WORKER }) } as never,
  );
  const words = () => JSON.stringify(messages.queue.mock.calls);
  return {
    ...table,
    given: table.words.giveBack,
    notices,
    messages,
    registry,
    service,
    words,
  };
}

const job = (version = 0) => ({ conversationId: 'conversation', version });

describe('ConversationTimers', () => {
  it('15 minutes: everyone is told again, once', async () => {
    const { service, notices, rows } = setup(conversation());
    await service.run(job(), after(15));
    await service.run(job(), after(15));
    expect(notices.tellTeam).toHaveBeenCalledOnce();
    expect(rows[0].remindedAt).toEqual(after(15));
  });

  it('an hour: the client gets the phone, the question still waits', async () => {
    const { service, rows, messages, registry, words } = setup(
      conversation({ remindedAt: after(15) }),
    );
    await service.run(job(), after(60));
    expect(rows[0]).toMatchObject({
      status: 'WAITING',
      waitingSince: NOON,
      releasedAt: after(60),
    });
    expect(words()).toContain('Администратор пока не ответил');
    expect(messages.deliver).toHaveBeenCalledWith('message');
    // The bot has been talking all the time.
    expect(registry.resumeDialog).not.toHaveBeenCalled();
  });

  it('an hour of a led talk: the bot answers again', async () => {
    const { service, rows, registry, given } = setup(
      led({ waitingSince: after(1), remindedAt: after(16) }),
    );
    await service.run(job(), after(61));
    expect(rows[0]).toMatchObject({ status: 'WAITING', staffUserId: null });
    expect(given).toHaveBeenCalledOnce();
    expect(registry.resumeDialog).toHaveBeenCalledWith('chat');
  });

  it('the salon closes on a led talk: the bot answers and the team hears of the wait', async () => {
    // 20:00 in Minsk, the client has written at 19:50.
    const { service, rows, registry, given, notices } = setup(
      led({ lastStaffAt: after(460), waitingSince: after(470) }),
    );
    await service.run(job(), after(480));
    expect(rows[0]).toMatchObject({ status: 'WAITING', staffUserId: null });
    expect(given).toHaveBeenCalledOnce();
    expect(notices.tellTeam).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'WAITING' }),
      expect.anything(),
      false,
      expect.anything(),
    );
    expect(registry.resumeDialog).toHaveBeenCalledWith('chat');
  });

  it('the talk of a muted person is closed, nobody is told', async () => {
    const { service, rows, notices } = setup(conversation(), false, NOON);
    await service.run(job(), after(15));
    expect(rows[0].status).toBe('CLOSED');
    expect(notices.tellTeam).not.toHaveBeenCalled();
  });

  it('a lost job goes again, one that is still expected does not', async () => {
    const { service, timers } = setup(conversation({ version: 2 }));
    expect(await service.requeueOverdue(after(17))).toBe(0);
    expect(await service.requeueOverdue(after(21))).toBe(1);
    expect(timers.send).toHaveBeenCalledExactlyOnceWith(job(2), after(21));
  });

  it('two hours of silence close the talk without a word', async () => {
    const { service, rows, messages } = setup(led());
    await service.run(job(), after(120));
    expect(rows[0].status).toBe('CLOSED');
    expect(messages.queue).not.toHaveBeenCalled();
  });

  it('a job of an older state does nothing', async () => {
    const { service, rows, notices } = setup(conversation({ version: 3 }));
    await service.run(job(2), after(15));
    expect(rows[0].version).toBe(3);
    expect(notices.tellTeam).not.toHaveBeenCalled();
  });

  it('comes later when the working hours have changed', async () => {
    const { service, rows, timers } = setup(conversation());
    await service.run(job(), after(10));
    expect(rows[0].version).toBe(0);
    expect(timers.send).toHaveBeenCalledWith(job(), after(15));
  });

  it('a business closed for not paying gives the phone at once', async () => {
    const { service, rows, words, notices } = setup(conversation(), true);
    await service.run(job(), after(15));
    expect(rows[0].status).toBe('CLOSED');
    expect(words()).toContain('Позвоните в салон: +375 17 200-00-00');
    expect(notices.tellTeam).not.toHaveBeenCalled();
  });
});
