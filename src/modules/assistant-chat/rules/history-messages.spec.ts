import { AssistantAction, AssistantActionStatus } from '@prisma/client';
import { HistoryRow, historyMessages } from './history-messages.js';

const now = new Date('2026-12-24T10:00:00Z');
const row = (patch: Partial<HistoryRow> = {}): HistoryRow => ({
  id: '34a55579-e66a-4c7b-ad73-3fc2030c0bbd',
  text: 'Кто завтра?',
  answer: 'Трое',
  choices: [],
  clarifies: false,
  records: null,
  finishedAt: null,
  action: null,
  ...patch,
});
const action = {
  tool: 'create_booking',
  input: { first_name: 'Вера', phone: '+375291234567' },
  preview: {
    titles: { ask: 'Записать?', done: 'Записано', notDone: 'Не записано' },
    subject: 'Вера, +375291234567',
    when: 'Завтра, 14:00',
    changes: [],
    lines: ['Стрижка'],
  },
  status: AssistantActionStatus.DONE,
  expiresAt: now,
} as unknown as AssistantAction;

describe('historyMessages', () => {
  it('repeats a question with its answer', () => {
    expect(historyMessages([row()], now)).toEqual([
      { role: 'user', content: 'Кто завтра?' },
      { role: 'assistant', content: 'Трое', toolCalls: [] },
    ]);
  });

  it('gives an action back as the call with what came of it, without contacts', () => {
    const messages = historyMessages(
      [row({ answer: 'Записать?', action })],
      now,
    );
    expect(messages).toMatchObject([
      { role: 'user' },
      {
        role: 'assistant',
        toolCalls: [{ id: '34a55579e', name: 'create_booking' }],
      },
      {
        role: 'tool',
        callId: '34a55579e',
        content: expect.stringContaining('Итог: Записано') as string,
      },
      { role: 'assistant', content: 'Показано.' },
    ]);
    expect(JSON.stringify(messages)).not.toContain('1234567');
    expect(messages[1]).toMatchObject({
      toolCalls: [{ arguments: '{"first_name":"Вера"}' }],
    });
  });

  it('gives buttons back as the call that made them', () => {
    const [, asked, seen] = historyMessages(
      [row({ answer: 'К кому?', choices: ['Ольга'] })],
      now,
    );
    expect(asked).toMatchObject({
      toolCalls: [
        {
          name: 'offer_choices',
          arguments: expect.stringContaining('Ольга') as string,
        },
      ],
    });
    expect(seen).toMatchObject({ role: 'tool', callId: '34a55579e' });
  });

  it('says which buttons were a clarifying question', () => {
    const clarifiesOf = (clarifies: boolean) => {
      const [, asked] = historyMessages(
        [row({ choices: ['Ольга'], clarifies })],
        now,
      );
      return asked.role === 'assistant'
        ? (JSON.parse(asked.toolCalls[0].arguments) as object)
        : null;
    };
    expect(clarifiesOf(true)).toMatchObject({ clarifies: true });
    expect(clarifiesOf(false)).toMatchObject({ clarifies: false });
  });

  it('never puts a question right after the answer of a tool', () => {
    const roles = historyMessages(
      [row({ action }), row({ choices: ['Ольга'] }), row()],
      now,
    ).map(({ role }) => role);
    roles.forEach((role, index) => {
      if (role === 'user' && index) expect(roles[index - 1]).toBe('assistant');
      if (role === 'tool') expect(roles[index + 1]).toBe('assistant');
    });
  });

  it('leaves out erased texts', () => {
    expect(historyMessages([row({ text: null, answer: null })], now)).toEqual(
      [],
    );
  });
});
