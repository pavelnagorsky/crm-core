import { AiFeature, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { SlidingWindowStore } from '../../../shared/rate-limit/interfaces/sliding-window-store.interface.js';
import { AiAllowanceService } from '../../ai-allowance/services/ai-allowance.service.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { AssistantAsk } from '../interfaces/assistant-question.interface.js';
import { AssistantActionsService } from './assistant-actions.service.js';
import { AssistantAskService } from './assistant-ask.service.js';
import { AssistantContextService } from './assistant-context.service.js';
import { AssistantQueueService } from './assistant-queue.service.js';
import { AssistantRequestsService } from './assistant-requests.service.js';
import { AssistantReadyQuestionsService } from './assistant-ready-questions.service.js';

const user = { sub: 'u' } as TokenPayloadDto;
const NOW = new Date('2026-12-24T10:00:00Z');
const earlier = {
  id: 'r0',
  brandId: 'other',
  text: 'Запиши Анну',
  choices: ['Ольга', 'Дмитрий'],
  status: 'DONE',
  createdAt: new Date('2026-12-24T07:00:00Z'),
  talkUntil: null as Date | null,
};
const violation = (...fields: string[]) =>
  new Prisma.PrismaClientKnownRequestError('unique', {
    code: 'P2002',
    clientVersion: '0',
    meta: { target: fields },
  });

function setup(
  options: {
    repeated?: object;
    earlier?: object;
    within?: boolean;
    free?: boolean;
    review?: string;
    period?: string | null;
    createFails?: Error;
    /** What is being answered. */
    active?: object;
    freeWords?: boolean;
  } = {},
) {
  const table = {
    findUnique: vi.fn().mockResolvedValue(options.repeated ?? null),
    findFirst: vi.fn().mockResolvedValue(options.earlier ?? null),
    create: options.createFails
      ? vi.fn().mockRejectedValue(options.createFails)
      : vi.fn().mockResolvedValue({ id: 'r' }),
    findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 'r' }),
    update: vi.fn(({ data }: { data: object }) =>
      Promise.resolve({ id: 'r', ...data }),
    ),
    updateMany: vi.fn().mockResolvedValue({ count: options.free ? 1 : 0 }),
  };
  const db = {
    assistantRequest: table,
    $transaction: (work: (tx: unknown) => unknown) =>
      work({ assistantRequest: table }),
  } as unknown as DatabaseService;
  const allowance = {
    take: vi
      .fn()
      .mockResolvedValue(options.period === undefined ? 'p' : options.period),
    release: vi.fn(),
  };
  const send = vi.fn();
  const choose = vi.fn();
  const requests = {
    replace: vi.fn().mockResolvedValue(options.active ?? null),
    takeFreeWords: vi.fn().mockResolvedValue(options.freeWords ?? false),
  };
  const assertOpenBrand = vi.fn().mockResolvedValue(undefined);
  const service = new AssistantAskService(
    db,
    { assertOpenBrand } as unknown as AssistantContextService,
    allowance as unknown as AiAllowanceService,
    {
      reviewReply: vi
        .fn()
        .mockResolvedValue(
          options.review ? { brandId: 'other', words: options.review } : null,
        ),
    } as unknown as AssistantReadyQuestionsService,
    { choose } as unknown as AssistantActionsService,
    requests as unknown as AssistantRequestsService,
    { send } as unknown as AssistantQueueService,
    {
      tryAcquire: () => Promise.resolve(options.within ?? true),
    } as unknown as SlidingWindowStore,
  );
  const ask = (
    what: AssistantAsk = { kind: 'text', brandId: 'b', text: 'Кто завтра?' },
  ) => service.ask(user, { externalId: 'e', ask: what }, NOW);
  const written = () =>
    (
      table.create.mock.calls[0][0] as {
        data: {
          text: string;
          talkUntil: Date | null;
          draftId: number;
          period?: string | null;
        };
      }
    ).data;
  const wordsAsked = () => written().text;
  return {
    service,
    ask,
    written,
    wordsAsked,
    table,
    allowance,
    send,
    choose,
    requests,
    assertOpenBrand,
  };
}

const choice = { kind: 'choice', requestId: 'r0', index: 1 } as const;

describe('ask', () => {
  it('writes the question, counts it and queues it', async () => {
    const run = setup();
    expect(await run.ask()).toMatchObject({ id: 'r', period: 'p' });
    expect(run.wordsAsked()).toBe('Кто завтра?');
    expect(run.allowance.take).toHaveBeenCalledWith(
      user,
      { brandId: 'b', feature: AiFeature.TEAM_ASSISTANT },
      { free: false },
      expect.anything(),
      NOW,
    );
    expect(run.send).toHaveBeenCalledWith('r', expect.anything());
  });

  it('takes the place among the questions of the person before the allowance', async () => {
    const run = setup({
      createFails: violation('userId'),
    });
    await expect(run.ask()).rejects.toMatchObject({ errorCode: 'AI_BUSY' });
    expect(run.allowance.take).not.toHaveBeenCalled();
  });

  it('answers a repeat with the first request, also of the same moment', async () => {
    const repeated = { id: 'first' };
    const run = setup({ repeated });
    expect(await run.ask()).toBe(repeated);
    expect(run.table.create).not.toHaveBeenCalled();

    const race = setup({ createFails: violation('userId', 'externalId') });
    race.table.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(repeated);
    expect(await race.ask()).toBe(repeated);
  });

  it('does not refresh billing for an uncounted request', async () => {
    const run = setup({ period: null });
    await run.ask();
  });

  it('refuses a stranger and a person over the day', async () => {
    const run = setup();
    run.assertOpenBrand.mockRejectedValue(new Error('403'));
    await expect(run.ask()).rejects.toThrow('403');
    expect(run.table.create).not.toHaveBeenCalled();
    await expect(setup({ within: false }).ask()).rejects.toMatchObject({
      errorCode: 'AI_DAILY_LIMIT',
    });
  });

  it.each([true, false])(
    'choice: the words of the button; free when it was promised: %s',
    async (free) => {
      const run = setup({ earlier, free });
      await run.ask(choice);
      expect(run.wordsAsked()).toBe('Дмитрий');
      expect(run.table.findFirst).toHaveBeenCalledWith({
        where: { id: 'r0', userId: 'u' },
      });
      expect(run.table.updateMany).toHaveBeenCalledWith({
        where: { id: 'r0', nextIsFree: true },
        data: { nextIsFree: false },
      });
      expect(run.choose).toHaveBeenCalledWith(
        'r0',
        'Дмитрий',
        expect.anything(),
      );
      expect(run.allowance.take.mock.calls[0][2]).toEqual({ free });
    },
  );

  it('retry: the same words of a failed request', async () => {
    const run = setup({ earlier: { ...earlier, status: 'FAILED' } });
    await run.ask({ kind: 'retry', requestId: 'r0' });
    expect(run.wordsAsked()).toBe('Запиши Анну');
    expect(run.choose).not.toHaveBeenCalled();
  });

  it('a button goes on with the talk of its message, a written question with the last one', async () => {
    const written = setup();
    await written.ask();
    expect(written.written().talkUntil).toBeNull();
    const pressed = setup({ earlier });
    await pressed.ask(choice);
    expect(pressed.written().talkUntil).toEqual(earlier.createdAt);
  });

  it('retry: the same talk as of the failed one', async () => {
    const talkUntil = new Date('2026-12-23T18:00:00Z');
    const failed = { ...earlier, status: 'FAILED' };
    const ofButton = setup({ earlier: { ...failed, talkUntil } });
    await ofButton.ask({ kind: 'retry', requestId: 'r0' });
    expect(ofButton.written().talkUntil).toEqual(talkUntil);
    const ofWords = setup({ earlier: failed });
    await ofWords.ask({ kind: 'retry', requestId: 'r0' });
    expect(ofWords.written().talkUntil).toEqual(earlier.createdAt);
  });

  it.each([
    ['a button that is not there', { ...choice, index: 5 }],
    ['a retry of an answered one', { kind: 'retry', requestId: 'r0' }],
    ['a card that is gone', { kind: 'reviewCard', cardId: 'c' }],
  ] as [string, AssistantAsk][])('refuses %s', async (_, what) => {
    const run = setup({ earlier });
    await expect(run.ask(what)).rejects.toMatchObject({
      errorCode: 'AI_BUTTON_OLD',
    });
    expect(run.allowance.take).not.toHaveBeenCalled();
  });

  it.each([choice, { kind: 'reviewCard', cardId: 'c' }] as AssistantAsk[])(
    'a button asks about the business of its message: %j',
    async (what) => {
      const run = setup({ earlier, review: 'Напиши ответ' });
      await run.ask(what);
      expect(run.assertOpenBrand).toHaveBeenCalledWith(user, 'other', NOW);
      expect(run.table.create.mock.calls[0][0]).toMatchObject({
        data: { brandId: 'other' },
      });
      expect(run.allowance.take.mock.calls[0][1]).toMatchObject({
        brandId: 'other',
      });
    },
  );

  it('asks the ready question as any other', async () => {
    const review = setup({ review: 'Напиши ответ' });
    await review.ask({ kind: 'reviewCard', cardId: 'c' });
    expect(review.wordsAsked()).toBe('Напиши ответ');
    expect(review.allowance.take.mock.calls[0][2]).toEqual({ free: false });
  });
});

describe('pressed', () => {
  const pressedChoice = { requestId: 'r1', index: 1 };

  it('gives the answer with what was chosen, or the action', async () => {
    const row = {
      brandId: 'b',
      choices: ['a', 'b'],
      answer: 'Кому?',
      records: null,
      link: null,
      action: null,
    };
    const extras = { brand: 'b', records: [], copy: null, link: null };
    expect(
      await setup({ earlier: row }).service.pressed('u', pressedChoice),
    ).toEqual({ ...extras, chosen: 'b', answer: 'Кому?', action: null });
    const action = { id: 'act' };
    expect(
      await setup({ earlier: { ...row, action } }).service.pressed(
        'u',
        pressedChoice,
      ),
    ).toEqual({ ...extras, chosen: 'b', answer: null, action });
  });

  it('is empty for a message that is gone', async () => {
    expect(await setup().service.pressed('u', pressedChoice)).toBeNull();
  });
});

describe('words during an answer', () => {
  const active = {
    id: 'r1',
    brandId: 'b',
    text: 'Запиши Анну',
    draftId: 7,
    period: 'p',
    talkUntil: new Date('2026-12-24T07:00:00Z'),
  };

  it('are one question with it, in the same place of the allowance', async () => {
    const run = setup({ active });
    await run.ask({ kind: 'text', brandId: 'b', text: 'на 14:00' });
    expect(run.written()).toMatchObject({
      text: 'Запиши Анну\nна 14:00',
      draftId: 7,
      period: 'p',
      talkUntil: active.talkUntil,
    });
    expect(run.allowance.take).not.toHaveBeenCalled();
    expect(run.send).toHaveBeenCalledWith('r', expect.anything());
  });

  it('keeps the new words whole when there are too many', async () => {
    const words = 'б'.repeat(1500);
    const run = setup({ active: { ...active, text: 'а'.repeat(5500) } });
    await run.ask({ kind: 'text', brandId: 'b', text: words });
    expect(run.wordsAsked()).toHaveLength(6000);
    expect(run.wordsAsked().endsWith(words)).toBe(true);
  });

  it('two at the same moment: the second one joins the first', async () => {
    const run = setup();
    run.table.create
      .mockRejectedValueOnce(violation('userId'))
      .mockResolvedValue({ id: 'r' });
    run.requests.replace
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(active);
    await run.ask();
    expect(run.table.create).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ text: 'Запиши Анну\nКто завтра?' }),
    });
  });

  it('«Ответить с ИИ» never joins it', async () => {
    const run = setup({
      active,
      review: 'Напиши ответ',
      createFails: violation('userId'),
    });
    await expect(
      run.ask({ kind: 'reviewCard', cardId: 'c' }),
    ).rejects.toMatchObject({ errorCode: 'AI_BUSY' });
    expect(run.requests.replace).not.toHaveBeenCalled();
    expect(run.requests.takeFreeWords).not.toHaveBeenCalled();
  });

  it('a button never replaces it', async () => {
    const run = setup({ earlier, createFails: violation('userId') });
    await expect(run.ask(choice)).rejects.toMatchObject({
      errorCode: 'AI_BUSY',
    });
    expect(run.requests.replace).not.toHaveBeenCalled();
  });
});

it('words that answer a question of the AI are free', async () => {
  const run = setup({ freeWords: true });
  await run.ask();
  expect(run.allowance.take.mock.calls[0][2]).toEqual({ free: true });
});
