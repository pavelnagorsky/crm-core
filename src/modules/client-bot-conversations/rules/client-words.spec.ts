import { NOON, SCHEDULE } from '../testing/fixtures.js';
import { noAnswerScreen, passedText, testScreen } from './client-words.js';

const at = (iso: string) => new Date(iso);

describe('what the client reads when a question is passed on', () => {
  it('while the salon works', () => {
    expect(passedText(SCHEDULE, NOON)).toBe(
      'Передал администратору, ответ придёт сюда.',
    );
  });

  it.each([
    // Wednesday 21:00.
    ['2026-12-30T18:00:00Z', 'Салон уже закрыт, ответят завтра после 10:00.'],
    // Wednesday 08:00.
    ['2026-12-30T05:00:00Z', 'Салон ещё закрыт, ответят сегодня после 10:00.'],
    // Saturday 17:00, Sunday is off.
    [
      '2027-01-02T14:00:00Z',
      'Салон уже закрыт, ответят в понедельник после 10:00.',
    ],
    // Sunday.
    [
      '2027-01-03T09:00:00Z',
      'Салон сегодня не работает, ответят завтра после 10:00.',
    ],
  ])('at %s: %s', (now, words) => {
    expect(passedText(SCHEDULE, at(now))).toBe(
      `Передал администратору. ${words}`,
    );
  });

  it('a test bot disturbs nobody and shows what the client would see', () => {
    expect(testScreen('Передал.').lines).toEqual([
      'Это проверка, администратора не беспокоим. Клиент увидит:',
      '«Передал.»',
    ]);
  });

  it('an hour without an answer: the phone and what the bot can do', () => {
    const screen = noAnswerScreen('+375 17 200-00-00');
    expect(screen.lines).toEqual([
      'Администратор пока не ответил. Можно позвонить в салон: +375 17 200-00-00',
    ]);
    expect(screen.buttons.flat().map(({ label }) => label)).toEqual([
      'Записаться',
      'Мои записи',
    ]);
  });
});
