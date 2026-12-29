import { ClientBotAuthor, ClientBotMessageStatus } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  clientScreen,
  pressButton,
} from '../../client-bot/rules/client-screen.js';
import { talkOf } from './talk-of.js';

type Row = Parameters<typeof talkOf>[0][number];

const { RECEIVED, SENT, UNANSWERED } = ClientBotMessageStatus;
const at = (minute: number) => new Date(Date.UTC(2026, 11, 26, 9, minute));

const wrote = (
  text: string | null,
  status: ClientBotMessageStatus = UNANSWERED,
  minute = 0,
): Row => ({
  id: `row-${minute}`,
  author: ClientBotAuthor.CLIENT,
  kind: text ? 'TEXT' : 'OTHER',
  text,
  photoKey: null,
  payload: null,
  status,
  createdAt: at(minute),
});
const bot = (line: string, kind = 'ANSWER'): Row => ({
  id: 'bot',
  author: ClientBotAuthor.BOT,
  kind,
  text: null,
  photoKey: null,
  payload: {
    screen: clientScreen({
      lines: [line],
      buttons: [[pressButton('Записаться', { do: 'book' })]],
    }),
  } as unknown as Row['payload'],
  status: SENT,
  createdAt: at(0),
});

describe('talkOf', () => {
  it('answers every text that waits', () => {
    const talk = talkOf([
      wrote('Привет', RECEIVED),
      bot('Что хотите?'),
      wrote('маникюр', UNANSWERED, 1),
      wrote('завтра', UNANSWERED, 2),
    ]);
    expect(talk).toEqual({
      fresh: ['маникюр', 'завтра'],
      before: [
        { who: 'client', text: 'Привет' },
        { who: 'bot', text: 'Что хотите?', buttons: ['Записаться'] },
      ],
      lastId: 'row-2',
      until: at(2),
      serverButtons: ['Записаться'],
    });
  });

  it('does not take variants the model has written for facts', () => {
    const variants = {
      ...bot('Во сколько?'),
      payload: {
        screen: clientScreen({
          buttons: [
            [pressButton('15:00?', { do: 'choice', id: 'x', index: 0 })],
          ],
        }),
        choices: [{ do: 'say', text: '15:00?' }],
      } as unknown as Row['payload'],
    };
    const talk = talkOf([variants, wrote('можно?')]);
    expect(talk?.before[0].buttons).toEqual(['15:00?']);
    expect(talk?.serverButtons).toEqual([]);
  });

  it.each([
    ['a notice', bot('Завтра ждём вас', 'BOOKING_REMINDER')],
    ['an answer to a sticker', bot('Понимаю только текст')],
    ['a sticker', wrote(null, RECEIVED)],
  ])('%s after the text does not answer it', (_, row) => {
    expect(talkOf([wrote('маникюр'), row])?.fresh).toEqual(['маникюр']);
  });

  it('has nothing to answer', () => {
    expect(talkOf([wrote('маникюр', RECEIVED), bot('Когда?')])).toBeNull();
  });

  it('hides phones from the model', () => {
    const talk = talkOf([wrote('мой номер +375 29 123-45-67')]);
    expect(talk?.fresh[0]).not.toContain('123');
  });
});
