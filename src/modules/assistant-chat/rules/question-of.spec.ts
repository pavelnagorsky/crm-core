import { BadRequestException } from '@nestjs/common';
import { AskAssistantDto } from '../dto/ask-assistant.dto.js';
import { questionOf } from './question-of.js';

const base = { externalId: 'e' };

describe('questionOf', () => {
  it.each([
    [
      { brandId: 'b', text: 'Кто завтра?' },
      { kind: 'text', brandId: 'b', text: 'Кто завтра?' },
    ],
    [
      { choice: { requestId: 'r', index: 0 } },
      { kind: 'choice', requestId: 'r', index: 0 },
    ],
    [{ retry: 'r' }, { kind: 'retry', requestId: 'r' }],
    [
      { invite: { locationId: 'l', day: '2026-12-25' } },
      { kind: 'invite', locationId: 'l', day: '2026-12-25' },
    ],
    [{ reviewCard: 'c' }, { kind: 'reviewCard', cardId: 'c' }],
  ])('reads %j', (fields, ask) => {
    expect(questionOf({ ...base, ...fields } as AskAssistantDto)).toEqual({
      ...base,
      ask,
    });
  });

  it.each([{}, { text: 'Кто?' }, { brandId: 'b', text: 'Кто?', retry: 'r' }])(
    'refuses %j',
    (fields) => {
      expect(() =>
        questionOf({ ...base, ...fields } as AskAssistantDto),
      ).toThrow(BadRequestException);
    },
  );
});
