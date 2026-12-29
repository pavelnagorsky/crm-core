import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientBotTurn } from '../../client-bot/interfaces/client-bot-turn.interface.js';
import { step } from '../testing/fixtures.js';
import { DialogChoiceHandler } from './dialog-choice.handler.js';

const messages = {
  noteSaid: vi.fn(),
  forgetSaid: vi.fn(),
  dropButtons: vi.fn(),
};
const words = { take: vi.fn() };
const handler = new DialogChoiceHandler(
  {} as never,
  messages as never,
  {} as never,
  {} as never,
  words as never,
  { addHandler: vi.fn() } as never,
);
const press = () =>
  handler.handle({
    ...step(),
    choice: { do: 'say', text: 'Маникюр' },
    pressedId: 'question',
  } as unknown as ClientBotTurn);

describe('DialogChoiceHandler', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    messages.noteSaid.mockResolvedValue('said');
  });

  it('says the variant for the person and takes the buttons away', async () => {
    await press();
    expect(words.take).toHaveBeenCalledWith(
      expect.anything(),
      'Маникюр',
      'said',
    );
    expect(messages.dropButtons).toHaveBeenCalledWith(
      'question',
      'Вы выбрали: Маникюр',
    );
  });

  it('says it once', async () => {
    messages.noteSaid.mockResolvedValue(null);
    await press();
    expect(words.take).not.toHaveBeenCalled();
  });

  it('forgets the press that has failed: it comes again', async () => {
    words.take.mockRejectedValue(new Error('no database'));
    await expect(press()).rejects.toThrow('no database');
    expect(messages.forgetSaid).toHaveBeenCalledWith('said');
    expect(messages.dropButtons).not.toHaveBeenCalled();
  });
});
