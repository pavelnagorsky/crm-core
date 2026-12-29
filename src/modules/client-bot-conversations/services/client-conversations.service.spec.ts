import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { place } from '../../client-bot-booking/testing/fixtures.js';
import { conversationTable } from '../testing/conversation-table.js';
import { after, chat, conversation, led, NOON } from '../testing/fixtures.js';
import { ClientConversations } from './client-conversations.service.js';

function setup(
  rows = [] as ReturnType<typeof conversation>[],
  { places = [place()], isBlocked = false, isGuest = false } = {},
) {
  const table = conversationTable(rows);
  const notices = {
    tellTeam: vi.fn(async () => undefined),
    tellLeader: vi.fn(async () => undefined),
  };
  const messages = { answer: vi.fn(async () => 'message') };
  const registry = {
    acceptsDialogs: async () => true,
    resumeDialog: vi.fn(async () => true),
  };
  const chats = { expectQuestion: vi.fn(), forgetQuestion: vi.fn() };
  const service = new ClientConversations(
    table.store,
    notices as never,
    table.schedules as never,
    messages as never,
    {
      guestOf: async () => (isGuest ? null : { phone: '+375291234567' }),
    } as never,
    registry as never,
    {
      listed: async () => places,
      phoneOf: async () => '+375 17 200-00-00',
    } as never,
    { isBrandBlocked: async () => isBlocked } as never,
    table.words as never,
    chats as never,
  );
  const said = () => JSON.stringify(messages.answer.mock.calls);
  return { ...table, notices, messages, registry, service, said };
}

const step = (over: Partial<ClientBotChatWithBot> = {}, now = NOON) => ({
  chat: chat(over),
  isTest: false,
  now,
});
const turn = (
  over: Partial<ClientBotChatWithBot> = {},
  now = NOON,
): ClientBotTurn => ({
  ...step(over, now),
  event: { type: ClientBotEventType.TEXT, text: 'Привет', messageId: 1 },
  receivedId: 'received',
  pressedId: null,
  choice: null,
});

describe('ClientConversations', () => {
  it('an ordinary text is for the bot', async () => {
    const { service } = setup();
    expect(await service.takeText(turn())).toBe(false);
  });

  it('the text after «Администратор» goes to a person', async () => {
    const { service, rows, notices, said } = setup();
    expect(await service.takeText(turn({ asksAdminAt: after(-1) }))).toBe(true);
    expect(rows).toMatchObject([{ status: 'WAITING', locationId: 'loc' }]);
    expect(notices.tellTeam).toHaveBeenCalledOnce();
    expect(said()).toContain('Передал администратору, ответ придёт сюда.');
  });

  it('only a question really passed on is marked so, with the dialogue of the AI', async () => {
    const passed = setup();
    await passed.service.ask({ ...step(), dialogId: 'dialog' });
    expect(passed.messages.answer).toHaveBeenCalledWith(
      'chat',
      expect.objectContaining({ kind: 'PASSED_ON', dialogId: 'dialog' }),
    );
    const refused = setup([], { isBlocked: true });
    await refused.service.ask(step());
    expect(refused.said()).not.toContain('PASSED_ON');
    const test = setup();
    await test.service.ask({ ...step(), isTest: true });
    expect(test.said()).not.toContain('PASSED_ON');
  });

  it('an old «Администратор» is forgotten', async () => {
    const { service, rows } = setup();
    expect(await service.takeText(turn({ asksAdminAt: after(-61) }))).toBe(
      false,
    );
    expect(rows).toHaveLength(0);
  });

  it('a waiting question takes the text, the bot goes on', async () => {
    const { service, cards, notices } = setup([conversation()]);
    expect(await service.takeText(turn({}, after(3)))).toBe(false);
    expect(cards.refreshSource).toHaveBeenCalledOnce();
    expect(notices.tellTeam).not.toHaveBeenCalled();
  });

  it('the bot is silent while a person leads the talk, nothing is left to it yet', async () => {
    const { service, notices, words, registry } = setup([led()]);
    expect(await service.takeText(turn({}, after(3)))).toBe(true);
    expect(notices.tellLeader).toHaveBeenCalledOnce();
    expect(words.giveBack).not.toHaveBeenCalled();
    expect(registry.resumeDialog).not.toHaveBeenCalled();
  });

  it('the lead ran out before its timer: the earlier words go to the bot, the team hears of the wait', async () => {
    const { service, words, notices, registry, rows } = setup([
      led({ waitingSince: after(1) }),
    ]);
    expect(await service.takeText(turn({}, after(70)))).toBe(false);
    expect(rows[0]).toMatchObject({ status: 'WAITING', staffUserId: null });
    expect(words.giveBack).toHaveBeenCalledOnce();
    expect(notices.tellTeam).toHaveBeenCalledOnce();
    expect(registry.resumeDialog).toHaveBeenCalledWith('chat');
  });

  it('a text into a question nobody has answered in an hour is for the bot', async () => {
    const { service, notices, rows } = setup([
      conversation({ remindedAt: after(15), releasedAt: after(60) }),
    ]);
    expect(await service.takeText(turn({}, after(70)))).toBe(false);
    expect(rows[0].version).toBe(0);
    expect(notices.tellTeam).not.toHaveBeenCalled();
  });

  it('a new call goes to the chosen location when nobody has answered at the old one', async () => {
    const places = [place(), place({ id: 'north', name: 'Север' })];
    const { service, rows, notices } = setup(
      [conversation({ remindedAt: after(15), releasedAt: after(60) })],
      { places },
    );
    await service.ask(step({ locationId: 'north' }, after(70)));
    expect(rows).toMatchObject([
      { status: 'CLOSED', locationId: 'loc' },
      { status: 'WAITING', locationId: 'north' },
    ]);
    expect(notices.tellTeam).toHaveBeenCalledOnce();
  });

  it('calls the team again without repeating it to the client', async () => {
    const { service, notices, said } = setup([
      conversation({ remindedAt: after(15) }),
    ]);
    await service.ask(step({}, after(40)), { isSaid: true });
    expect(notices.tellTeam).toHaveBeenCalledOnce();
    expect(said()).not.toContain('Передал');
  });

  it('a question of a location gone from the bot does not hold the client', async () => {
    const places = [place({ id: 'north' }), place({ id: 'south' })];
    const { service, rows, said } = setup([conversation()], { places });
    await service.ask(step({}, after(5)));
    expect(said()).toContain('В какой филиал передать вопрос?');
    expect(rows).toHaveLength(1);
    await service.ask(step({ locationId: 'south' }, after(6)));
    expect(rows).toMatchObject([
      { status: 'CLOSED' },
      { status: 'WAITING', locationId: 'south' },
    ]);
  });

  it('a question that is still expected stays where it was asked', async () => {
    const places = [place(), place({ id: 'north' })];
    const { service, rows } = setup([conversation()], { places });
    await service.ask(step({ locationId: 'north' }, after(5)));
    expect(rows).toMatchObject([{ status: 'WAITING', locationId: 'loc' }]);
  });

  it('two hours later the text is for the bot again', async () => {
    const { service, rows } = setup([led()]);
    expect(await service.takeText(turn({}, after(121)))).toBe(false);
    expect(rows[0].status).toBe('CLOSED');
  });

  it('asks which location when there are several', async () => {
    const places = [place(), place({ id: 'north', name: 'Север' })];
    const { service, rows, said } = setup([], { places });
    await service.ask(step());
    expect(rows).toHaveLength(0);
    expect(said()).toContain('В какой филиал передать вопрос?');
  });

  it('gives the phone instead of a person: a muted one, a closed business, too many guests', async () => {
    const cases = [
      { over: { mutedAt: NOON } },
      { options: { isBlocked: true } },
      { options: { isGuest: true }, asked: 20 },
    ];
    for (const { over, options, asked } of cases) {
      const { service, rows, said, ...table } = setup([], options);
      table.asked.ofGuests = asked ?? 0;
      await service.ask(step(over));
      expect(rows).toHaveLength(0);
      expect(said()).toContain('Позвоните в салон: +375 17 200-00-00');
    }
  });

  it('a test bot disturbs nobody', async () => {
    const { service, rows, notices, said } = setup();
    await service.ask({ ...step(), isTest: true });
    expect(rows).toHaveLength(0);
    expect(notices.tellTeam).not.toHaveBeenCalled();
    expect(said()).toContain('Это проверка');
  });

  it('a second call adds to the open question', async () => {
    const { service, rows, notices } = setup([conversation()]);
    await service.ask(step({}, after(5)));
    expect(rows).toHaveLength(1);
    expect(notices.tellTeam).not.toHaveBeenCalled();
  });

  it('knows whether a person leads the talk', async () => {
    const { service } = setup([led()]);
    expect(await service.isLed('chat', after(5))).toBe(true);
    expect(await service.isLed('chat', after(121))).toBe(false);
  });
});
