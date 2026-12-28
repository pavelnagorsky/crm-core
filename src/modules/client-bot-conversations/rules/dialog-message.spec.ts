import { ClientBotAuthor, ClientBotMessage } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { screenText } from '../../client-bot/rules/client-screen.js';
import { ClientDialogMessageKind } from '../enums/client-dialog-message-kind.enum.js';
import { staffAnswerScreen } from './client-words.js';
import { kindOf, textOf } from './dialog-message.js';

const LINES = [
  [{ text: 'Анна, ' }, { text: 'можно', bold: true }],
  [{ text: 'Ждём' }],
];

const answer = (patch: object) =>
  ({
    author: ClientBotAuthor.STAFF,
    kind: 'STAFF_ANSWER',
    text: null,
    photoKey: null,
    payload: { lines: LINES },
    ...patch,
  }) as unknown as ClientBotMessage;

describe('an answer of the salon', () => {
  it('has the same words before and after it is sent', () => {
    expect(textOf(answer({}))).toBe('Анна, можно\nЖдём');
    expect(screenText(staffAnswerScreen(LINES, null))).toBe(
      'Анна, можно\nЖдём',
    );
  });

  it('is a photo when it has only a picture', () => {
    const picture = answer({
      photoKey: 'key',
      text: '',
      payload: { lines: [] },
    });
    expect(textOf(picture)).toBeNull();
    expect(kindOf(picture)).toBe(ClientDialogMessageKind.PHOTO);
  });
});
