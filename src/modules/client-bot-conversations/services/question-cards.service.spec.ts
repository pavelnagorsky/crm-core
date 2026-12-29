import { ClientBotConversation, TelegramCard } from '@prisma/client';
import {
  after,
  chat,
  conversation,
  led,
  SCHEDULE,
} from '../testing/fixtures.js';
import { QuestionCards } from './question-cards.service.js';

vi.mock('../../staff-notifications/rules/staff-principal.rules.js', () => ({
  staffPrincipal: (userId: string) => userId,
  answersRequests: (userId: string) => userId !== 'stranger',
}));

function setup(row: ClientBotConversation | null) {
  const service = new QuestionCards(
    { find: async () => row } as never,
    {
      forPerson: async () => [{ text: 'Можно с собакой?', photoKey: null }],
    } as never,
    { of: async () => SCHEDULE } as never,
    { findById: async () => chat() } as never,
    {} as never,
    { of: async () => ({ phone: null, bookedAt: null }) } as never,
    { of: async () => 'Мария' } as never,
    { findName: async () => 'STUDIO 12' } as never,
    {
      findActiveByIds: async () => [
        { id: 'loc', name: 'Центр', timezone: 'Europe/Minsk' },
      ],
    } as never,
    { userAccess: async () => ({}) } as never,
    { clientDialog: () => 'https://klendo.test/dialog' } as never,
    { registerBuilder: vi.fn() } as never,
  );
  return (
    userId: string,
    minute: number,
    messageId: number | null = null,
    payload = {},
  ) =>
    service.build(
      { sourceId: 'conversation', messageId, payload } as TelegramCard,
      userId,
      after(minute),
    );
}

describe('QuestionCards.build', () => {
  it('a new question goes to whoever may answer it', async () => {
    const build = setup(conversation());
    expect(await build('anna', 1)).toMatchObject({
      kind: 'clientQuestion',
      data: { title: 'Клиент ждёт ответа' },
    });
    expect(await build('stranger', 1)).toBeNull();
  });

  it('nothing of the client stays with a person who may not answer any more', async () => {
    const screen = await setup(conversation())('stranger', 1, 5);
    expect(screen).toMatchObject({
      data: { subject: 'Больше недоступен', lines: [], notes: [], actions: [] },
    });
  });

  it('a card on its way is dropped when a colleague has answered, one in the chat is redrawn', async () => {
    const build = setup(led());
    expect(await build('anna', 1)).toBeNull();
    expect(await build('anna', 1, 5)).toMatchObject({
      data: { title: 'Отвечает Мария', actions: ['takeOver'] },
    });
  });

  it('below an answer the card comes always, what became of the answer is said once', async () => {
    const build = setup(led());
    const payload = { afterReply: true, note: 'Ваш ответ не отправлен.' };
    const first = await build('anna', 1, null, payload);
    expect(first).toMatchObject({
      data: { notes: expect.arrayContaining([payload.note]) },
    });
    const later = await build('anna', 1, 5, payload);
    expect(later).toMatchObject({
      data: { notes: expect.not.arrayContaining([payload.note]) },
    });
  });

  it('the reminder reaches colleagues although somebody leads the talk', async () => {
    const waiting = led({ waitingSince: after(1) });
    expect(await setup(waiting)('anna', 10)).toBeNull();
    const reminded = { ...waiting, remindedAt: after(16) };
    expect(await setup(reminded)('anna', 17)).toMatchObject({
      data: { title: 'Клиент ждёт уже 15 минут', actions: ['takeOver'] },
    });
  });

  it('nothing is drawn of a conversation that is gone', async () => {
    expect(await setup(null)('anna', 1)).toBeNull();
    expect(
      await setup(conversation({ locationId: null }))('anna', 1),
    ).toBeNull();
  });
});
