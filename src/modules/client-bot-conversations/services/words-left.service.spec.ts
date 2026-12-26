import { after, led, NOON } from '../testing/fixtures.js';
import { WordsLeft } from './words-left.service.js';

/** `minutes`: when the texts nobody has answered were written. */
function setup(minutes: number[]) {
  const questions = { giveBack: vi.fn(async () => undefined) };
  const words = {
    forBot: vi.fn(async () =>
      minutes.map((minute) => ({ createdAt: after(minute) })),
    ),
  };
  const tx = {} as never;
  const service = new WordsLeft(questions as never, words as never);
  const giveBack = (waitingSince: Date | null) =>
    service.giveBack(led({ waitingSince }), after(30), tx);
  return { questions, words, tx, giveBack };
}

describe('WordsLeft', () => {
  it('leaves the texts of the whole wait to the bot, in the same transaction', async () => {
    const { questions, words, tx, giveBack } = setup([-10, 0, 2]);
    expect(await giveBack(NOON)).toBe(true);
    expect(words.forBot).toHaveBeenCalledWith('chat', NOON, tx);
    expect(questions.giveBack).toHaveBeenCalledWith(
      'chat',
      NOON,
      after(30),
      tx,
    );
  });

  it('nothing is left when everything is answered or nobody waits', async () => {
    const answered = setup([]);
    expect(await answered.giveBack(NOON)).toBe(false);
    expect(answered.questions.giveBack).not.toHaveBeenCalled();
    const idle = setup([0]);
    expect(await idle.giveBack(null)).toBe(false);
    expect(idle.words.forBot).not.toHaveBeenCalled();
  });
});
