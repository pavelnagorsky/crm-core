import { AssistantAction, AssistantActionStatus } from '@prisma/client';
import { ToolPreview } from '../../assistant-tools/interfaces/tool-preview.interface.js';
import { actionChoices, actionForModel, actionView } from './action-view.js';

const NOW = new Date('2026-12-22T10:00:00Z');
const preview: ToolPreview = {
  titles: { ask: 'Записать?', done: 'Записано', notDone: 'Запись не создана' },
  subject: 'Анна К.',
  when: 'Завтра, 14:00',
  changes: [],
  lines: ['Маникюр'],
  quote: null,
  place: 'Центр',
  notice: 'Клиент узнает',
  confirm: [{ label: 'Записать', danger: false, input: { secret: 1 } }],
  drop: 'Не записывать',
  other: 'Другое время',
};
const action = (patch: Partial<AssistantAction> = {}) =>
  ({
    id: 'a',
    requestId: 'r',
    preview: preview as object,
    status: AssistantActionStatus.WAITING,
    result: null,
    rest: null,
    expiresAt: new Date('2026-12-22T10:15:00Z'),
    ...patch,
  }) as AssistantAction;

describe('actionView', () => {
  it('waits for the press with its buttons', () => {
    expect(actionView(action(), NOW)).toEqual({
      id: 'a',
      state: 'waiting',
      text: {
        tone: 'check',
        title: 'Записать?',
        subject: 'Анна К.',
        when: 'Завтра, 14:00',
        changes: [],
        lines: ['Маникюр'],
        quote: null,
        place: 'Центр',
      },
      notice: 'Клиент узнает',
      confirm: [{ label: 'Записать', danger: false }],
      other: { label: 'Другое время', request: 'r' },
      drop: 'Не записывать',
      next: null,
    });
  });

  it('goes on with the rest of the request once it has ended', () => {
    const rest = 'отменить Ольгу';
    const next = { label: rest, request: 'r', index: 1 };
    expect(actionView(action({ rest }), NOW).next).toBeNull();
    for (const status of ['DONE', 'FAILED', 'DROPPED'] as const)
      expect(actionView(action({ rest, status }), NOW).next).toEqual(next);
    expect(actionForModel(action({ rest }), NOW)).toContain(rest);
  });

  it('names the choices of its request', () => {
    expect(actionChoices({ preview, rest: 'отменить Ольгу' })).toEqual([
      'Другое время',
      'отменить Ольгу',
    ]);
    expect(
      actionChoices({ preview: { ...preview, other: null }, rest: null }),
    ).toEqual([]);
  });

  it.each([
    [{ expiresAt: NOW }, 'expired', 'Запись не создана', null],
    [{ status: 'RUNNING' }, 'unclear', 'Ещё выполняется', expect.any(String)],
    [{ status: 'DONE', result: 'Сообщим' }, 'final', 'Записано', 'Сообщим'],
    [
      { status: 'FAILED', result: 'Занято' },
      'final',
      'Запись не создана',
      'Занято',
    ],
    [{ status: 'DROPPED' }, 'final', 'Запись не создана', null],
  ] as const)('%j: %s', (patch, state, title, notice) => {
    const view = actionView(action(patch as Partial<AssistantAction>), NOW);
    expect(view).toMatchObject({
      state,
      text: { title },
      notice,
      confirm: [],
      other: null,
    });
  });
});

describe('actionForModel', () => {
  it.each([
    [{}, 'кнопку ещё не нажали'],
    [{ status: 'DONE' }, 'Записано'],
    [{ status: 'DONE', result: 'count: 12' }, 'Записано: count: 12'],
    [{ status: 'DROPPED' }, 'человек отказался'],
  ])('%j: tells how it ended', (patch, outcome) => {
    const text = actionForModel(action(patch as Partial<AssistantAction>), NOW);
    expect(text).toContain('Анна К.; Завтра, 14:00; Маникюр');
    expect(text).toContain(outcome);
  });
});
