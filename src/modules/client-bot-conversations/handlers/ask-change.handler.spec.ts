import { ClientChangeWay } from '../../bookings/enums/client-change-way.enum.js';
import { ClientBotEventType } from '../../client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import {
  booking,
  NOW,
  place,
  step,
} from '../../client-bot-booking/testing/fixtures.js';
import { AskChangeHandler } from './ask-change.handler.js';

describe('AskChangeHandler', () => {
  const own = { find: vi.fn(), offerMove: vi.fn(), askCancel: vi.fn() };
  const messages = { noteSaid: vi.fn(), forgetSaid: vi.fn() };
  const conversations = { ask: vi.fn() };
  const handler = new AskChangeHandler(
    own as never,
    messages as never,
    conversations as never,
    { addHandler: vi.fn() } as never,
  );
  const press = (
    what: 'askMove' | 'askCancel',
    over: Partial<ClientBotTurn> = {},
  ) =>
    handler.handle({
      ...step(),
      event: {
        type: ClientBotEventType.PRESS,
        press: { do: what, id: 'booking' },
      } as never,
      receivedId: null,
      pressedId: 'pressed',
      choice: null,
      ...over,
    });
  const visit = (changeWay: ClientChangeWay | null) => ({
    booking: booking(),
    place: place(),
    changeWay,
    canBeLate: false,
  });

  beforeEach(() => {
    vi.resetAllMocks();
    own.find.mockResolvedValue(visit(ClientChangeWay.ASK));
    messages.noteSaid.mockResolvedValue('said');
    conversations.ask.mockResolvedValue(true);
  });

  it('passes the wish to the location of the visit', async () => {
    await expect(press('askMove')).resolves.toBeNull();
    expect(messages.noteSaid).toHaveBeenCalledWith(
      'chat',
      'Прошу перенести запись: суббота, 2 января, 18:30, Маникюр, Центр',
      expect.stringContaining(':move:'),
    );
    expect(conversations.ask).toHaveBeenCalledWith(
      {
        chat: expect.objectContaining({ locationId: 'loc' }),
        isTest: false,
        now: NOW,
      },
      { at: 'loc' },
    );
    expect(messages.forgetSaid).not.toHaveBeenCalled();
  });

  it('is another wish once the salon has moved the visit', async () => {
    await press('askMove');
    own.find.mockResolvedValue({
      ...visit(ClientChangeWay.ASK),
      booking: booking({ startAt: new Date('2027-01-05T10:00:00Z') }),
    });
    await press('askMove');
    const [first, second] = messages.noteSaid.mock.calls.map(
      ([, , key]) => key,
    );
    expect(first).not.toBe(second);
  });

  it('says so when the wish is with the salon already', async () => {
    messages.noteSaid.mockResolvedValue(null);
    await expect(press('askCancel')).resolves.toBe(
      'Уже передали администратору',
    );
    expect(conversations.ask).not.toHaveBeenCalled();
  });

  it('may be pressed again when the wish has not got there', async () => {
    conversations.ask.mockResolvedValue(false);
    await press('askMove');
    expect(messages.forgetSaid).toHaveBeenCalledWith('said');

    conversations.ask.mockRejectedValue(new Error('down'));
    await expect(press('askMove')).rejects.toThrow('down');
    expect(messages.forgetSaid).toHaveBeenCalledTimes(2);
  });

  it.each([ClientChangeWay.SELF, null])(
    'follows the rules as they are now: %s',
    async (way) => {
      own.find.mockResolvedValue(visit(way));
      await press('askMove');
      expect(own.offerMove).toHaveBeenCalled();
      await press('askCancel');
      expect(own.askCancel).toHaveBeenCalled();
      expect(conversations.ask).not.toHaveBeenCalled();
    },
  );

  it('knows nothing of a booking of somebody else', async () => {
    own.find.mockResolvedValue(null);
    await expect(press('askMove')).resolves.toContain('уже не работает');
  });

  it('disturbs nobody in a test', async () => {
    await press('askMove', { isTest: true });
    expect(messages.noteSaid).not.toHaveBeenCalled();
    expect(conversations.ask).toHaveBeenCalled();
  });
});
