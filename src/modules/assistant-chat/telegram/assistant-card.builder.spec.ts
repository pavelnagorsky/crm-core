import { AssistantRequestStatus, TelegramCard } from '@prisma/client';
import { AssistantCardBuilder } from './assistant-card.builder.js';

const card = { sourceId: 'r' } as TelegramCard;
const build = (request: object | null, action: object | null = null) =>
  new AssistantCardBuilder(
    {} as never,
    { find: async () => request } as never,
    { findByRequest: async () => action } as never,
  ).build(card);

const { DONE, STOPPED, FAILED, RUNNING } = AssistantRequestStatus;

describe('AssistantCardBuilder', () => {
  it('shows the answer with its buttons', async () => {
    const message = 'Анна, здравствуйте! Есть время завтра.';
    const record = { kind: 'client', id: 'c', label: 'Анна' };
    const link = { label: 'Открыть услуги', url: 'https://klendo.by' };
    const request = {
      id: 'r',
      brandId: 'b',
      status: DONE,
      answer: `Трое\n\n«${message}»`,
      choices: ['Да'],
      records: Array.from({ length: 7 }, () => record),
      link,
    };
    expect(await build(request)).toEqual({
      kind: 'answer',
      data: {
        request: 'r',
        markdown: 'Трое',
        choices: ['Да'],
        brand: 'b',
        records: Array.from({ length: 5 }, () => record),
        copy: { label: 'Скопировать текст', text: message },
        link,
      },
    });
  });

  it('shows the action instead of the answer', async () => {
    const action = {
      id: 'a',
      requestId: 'r',
      status: 'DROPPED',
      preview: { titles: { notDone: 'Не записано' }, changes: [], lines: [] },
    };
    expect(await build({ id: 'r', status: DONE }, action)).toMatchObject({
      kind: 'action',
      data: { id: 'a', state: 'final' },
    });
  });

  it.each([
    [{ id: 'r', status: STOPPED }, 'answerStopped'],
    [{ id: 'r', status: FAILED }, 'answerFailed'],
  ])('tells how %j ended', async (request, kind) => {
    expect(await build(request)).toMatchObject({ kind });
  });

  it.each([
    null,
    { id: 'r', status: RUNNING },
    { id: 'r', status: DONE, answer: null },
  ])('has nothing to show for %j', async (request) => {
    expect(await build(request)).toBeNull();
  });
});
