import { LateTold } from '../../booking-lateness/enums/late-told.enum.js';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { booking, NOW, place, step } from '../testing/fixtures.js';
import { LateHandler } from './late.handler.js';

describe('LateHandler', () => {
  const own = { find: vi.fn() };
  const lateness = { tell: vi.fn() };
  const messages = { answer: vi.fn() };
  const handler = new LateHandler(
    own as never,
    lateness as never,
    messages as never,
    { addHandler: vi.fn() } as never,
  );
  const said = () => JSON.stringify(messages.answer.mock.calls);
  const press = (what: object, over: Partial<ClientBotTurn> = {}) =>
    handler.handle({
      ...step(),
      event: { type: ClientBotEventType.PRESS, press: what } as never,
      receivedId: null,
      pressedId: 'pressed',
      choice: null,
      ...over,
    });
  const minutes = (over: Partial<ClientBotTurn> = {}) =>
    press(
      { do: 'choice', id: 'pressed', index: 1 },
      { choice: { do: 'lateBy', bookingId: 'booking', minutes: 20 }, ...over },
    );
  const visit = (canBeLate: boolean) => ({
    booking: booking(),
    place: place(),
    changeWay: null,
    canBeLate,
  });

  beforeEach(() => {
    vi.resetAllMocks();
    own.find.mockResolvedValue(visit(true));
    lateness.tell.mockResolvedValue(LateTold.TOLD);
  });

  it('asks for how long under the visit', async () => {
    await press({ do: 'late', id: 'booking' });
    expect(said()).toContain('На сколько задержитесь?');
    expect(messages.answer).toHaveBeenCalledWith(
      'chat',
      expect.objectContaining({
        instead: undefined,
        choices: [10, 20, 30].map((value) =>
          expect.objectContaining({ label: `${value} минут` }),
        ),
      }),
    );
  });

  it('tells the salon and says so in the same message', async () => {
    await minutes();
    expect(lateness.tell).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'booking' }),
      { minutes: 20, chatId: 'chat' },
      expect.anything(),
      NOW,
    );
    expect(said()).toContain('Передал салону, что вы задержитесь на 20 минут.');
    expect(messages.answer.mock.lastCall![1]).toMatchObject({
      instead: 'pressed',
    });
  });

  it.each([
    [LateTold.TOO_OFTEN, 'Салон уже знает'],
    [LateTold.NOT_EXPECTED, 'сейчас нельзя'],
  ])('is honest when the salon was not told: %s', async (told, words) => {
    lateness.tell.mockResolvedValue(told);
    await minutes();
    expect(said()).toContain(words);
    expect(said()).not.toContain('Передал салону');
  });

  it('says it is no use before or after the time', async () => {
    own.find.mockResolvedValue(visit(false));
    await press({ do: 'late', id: 'booking' });
    await minutes();
    expect(lateness.tell).not.toHaveBeenCalled();
    expect(said()).toContain('Мои записи');
  });

  it('disturbs nobody in a test, knows nothing of other people', async () => {
    await minutes({ isTest: true });
    expect(lateness.tell).not.toHaveBeenCalled();
    own.find.mockResolvedValue(null);
    await expect(minutes()).resolves.toContain('уже не работает');
  });
});
