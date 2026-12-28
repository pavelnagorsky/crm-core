import { ClientBotConversation } from '@prisma/client';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { after, chat, conversation, led, NOON } from '../testing/fixtures.js';
import { PhotoHandler } from './photo.handler.js';

function setup(talk: ClientBotConversation | null, isForAdmin = false) {
  const conversations = {
    isForAdmin: () => isForAdmin,
    addWords: vi.fn(async () => talk),
    ask: vi.fn(async () => undefined),
  };
  const messages = { answer: vi.fn(async () => 'message') };
  const handler = new PhotoHandler(
    conversations as never,
    messages as never,
    { addHandler: vi.fn() } as never,
  );
  const send = (over: Partial<ClientBotTurn> = {}) =>
    handler.handle({
      chat: chat(),
      event: { type: ClientBotEventType.PHOTO, photoId: 'photo' } as never,
      receivedId: 'received',
      pressedId: null,
      choice: null,
      isTest: false,
      now: NOON,
      ...over,
    });
  const said = () => JSON.stringify(messages.answer.mock.calls);
  return { conversations, messages, send, said };
}

describe('PhotoHandler', () => {
  it('asks whether to show it to a person', async () => {
    const { send, said } = setup(null);
    await send();
    expect(said()).toContain('Фото я не вижу. Показать его администратору?');
  });

  it('goes into the question the salon is about to answer', async () => {
    const { send, said } = setup(conversation());
    await send();
    expect(said()).toContain('Передал администратору, ответ придёт сюда.');
    expect(said()).toContain('PASSED_ON');
  });

  it('asks again when nobody has answered in an hour: the team is not told by a photo', async () => {
    const { send, said } = setup(conversation({ releasedAt: after(-10) }));
    await send();
    expect(said()).toContain('Показать администратору');
    expect(said()).not.toContain('PASSED_ON');
  });

  it('the bot is silent while a person leads the talk or has muted the client', async () => {
    const talk = setup(led());
    await talk.send();
    expect(talk.messages.answer).not.toHaveBeenCalled();
    const muted = setup(null);
    await muted.send({ chat: chat({ mutedAt: NOON }) });
    expect(muted.messages.answer).not.toHaveBeenCalled();
  });

  it('after «Администратор» it is the question itself', async () => {
    const { send, conversations } = setup(null, true);
    await send();
    expect(conversations.ask).toHaveBeenCalledOnce();
  });

  it('a test bot keeps it to itself', async () => {
    const { send, conversations } = setup(null);
    await send({ isTest: true });
    expect(conversations.addWords).not.toHaveBeenCalled();
  });
});
