import {
  AiFeature,
  AssistantActionStatus,
  AssistantRequestStatus,
  Prisma,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AiAllowanceService } from '../../ai-allowance/services/ai-allowance.service.js';
import { AssistantWaitingKind } from '../enums/assistant-waiting-kind.enum.js';
import { AssistantOutcome } from '../interfaces/assistant-outcome.type.js';
import { AssistantTelegramService } from '../telegram/assistant-telegram.service.js';
import { AssistantActionsService } from './assistant-actions.service.js';
import { AssistantRequestsService } from './assistant-requests.service.js';

const { QUEUED, RUNNING, STOPPING, DONE, STOPPED, FAILED, REPLACED } =
  AssistantRequestStatus;
const NOW = new Date('2026-12-24T10:00:00Z');
const spent = {
  steps: 2,
  inputTokens: 10,
  outputTokens: 3,
  cost: 0.1,
  model: 'm',
};
const answer = { text: 'Трое', choices: ['Да'], clarifies: false };

function setup(
  options: { changed?: number; period?: string | null; chat?: boolean } = {},
) {
  const table = {
    findUnique: vi.fn(({ where }: { where: { id: string } }) =>
      Promise.resolve({
        id: where.id,
        userId: 'u',
        brandId: 'b',
        period: options.period === undefined ? 'p' : options.period,
      }),
    ),
    findFirst: vi.fn().mockResolvedValue({ id: 'r' }),
    findMany: vi.fn().mockResolvedValue([]),
    updateMany: vi.fn().mockResolvedValue({ count: options.changed ?? 1 }),
    updateManyAndReturn: vi.fn().mockResolvedValue([]),
  };
  const db = {
    assistantRequest: table,
    $transaction: (work: (tx: unknown) => unknown) =>
      work({ assistantRequest: table }),
  } as unknown as DatabaseService;
  const allowance = { release: vi.fn() };
  const actions = { offer: vi.fn(), eraseOld: vi.fn() };
  const telegram = {
    recipient: vi
      .fn()
      .mockResolvedValue(options.chat === false ? null : { linkId: 'l' }),
    sendEnd: vi.fn(),
    openedSince: vi.fn().mockResolvedValue(false),
    writer: vi.fn().mockResolvedValue({ linkId: 'l', userId: 'u' }),
  };
  const service = new AssistantRequestsService(
    testDb(db),
    allowance as unknown as AiAllowanceService,
    actions as unknown as AssistantActionsService,
    telegram as unknown as AssistantTelegramService,
  );
  const written = () =>
    table.updateMany.mock.calls[0][0] as { where: object; data: object };
  return { service, table, allowance, actions, telegram, written };
}

describe('finish', () => {
  it('writes the answer once and sends it', async () => {
    const run = setup();
    expect(await run.service.finish('r', { status: DONE, answer }, spent)).toBe(
      true,
    );
    expect(run.written()).toEqual({
      where: { id: 'r', status: { in: [RUNNING, STOPPING] } },
      data: expect.objectContaining({
        status: DONE,
        answer: 'Трое',
        choices: ['Да'],
        nextIsFree: false,
        ...spent,
      }) as object,
    });
    expect(run.telegram.sendEnd).toHaveBeenCalledOnce();
    expect(run.allowance.release).not.toHaveBeenCalled();
  });

  it.each([
    ['a counted request', 'p', true],
    ['a free one: a talk of questions would never be counted', null, false],
  ])('a question back to the person after %s', async (_, period, free) => {
    const run = setup({ period });
    const asks = { ...answer, clarifies: true };
    await run.service.finish('r', { status: DONE, answer: asks }, spent);
    expect(run.written().data).toMatchObject({
      clarifies: true,
      nextIsFree: free,
    });
  });

  it('a failure gives the request back; a free one stays free for the retry', async () => {
    const failed: AssistantOutcome = { status: FAILED, errorCode: 'X' };
    const counted = setup();
    await counted.service.finish('r', failed, spent);
    expect(counted.allowance.release).toHaveBeenCalledWith(
      { brandId: 'b', feature: AiFeature.TEAM_ASSISTANT },
      'p',
    );
    expect(counted.written().data).toMatchObject({
      period: null,
      nextIsFree: false,
      errorCode: 'X',
    });
    const free = setup({ period: null });
    await free.service.finish('r', failed, spent);
    expect(free.allowance.release).not.toHaveBeenCalled();
    expect(free.written().data).toMatchObject({ nextIsFree: true });
  });

  it('a stop in the middle has cost something', async () => {
    const run = setup();
    await run.service.finish('r', { status: STOPPED }, spent);
    expect(run.allowance.release).not.toHaveBeenCalled();
    expect(run.telegram.sendEnd).toHaveBeenCalledOnce();
  });

  it('keeps the offered action with the answer', async () => {
    const run = setup();
    const action = { tool: 'create_booking', input: {}, preview: {} };
    const offered = { ...answer, action } as never;
    await run.service.finish('r', { status: DONE, answer: offered }, spent);
    expect(run.actions.offer).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'r', userId: 'u' }),
      action,
    );
  });

  it('loses to the one who ended it first', async () => {
    const run = setup({ changed: 0 });
    const failed: AssistantOutcome = { status: FAILED, errorCode: 'X' };
    expect(await run.service.finish('r', failed, spent)).toBe(false);
    expect(run.allowance.release).not.toHaveBeenCalled();
    expect(run.telegram.sendEnd).not.toHaveBeenCalled();
  });

  it('ends also without a chat', async () => {
    const run = setup({ chat: false });
    expect(await run.service.finish('r', { status: STOPPED }, spent)).toBe(
      true,
    );
    expect(run.telegram.sendEnd).not.toHaveBeenCalled();
  });
});

describe('stop', () => {
  it('before the start ends it at once and gives it back', async () => {
    const run = setup();
    await run.service.stop('u', 7);
    expect(run.written()).toMatchObject({
      where: { status: { in: [QUEUED] } },
      data: { status: STOPPED, period: null },
    });
    expect(run.allowance.release).toHaveBeenCalledOnce();
    expect(run.table.updateMany).toHaveBeenCalledOnce();
  });

  it('in the middle only asks the worker', async () => {
    const run = setup({ changed: 0 });
    await run.service.stop('u', 7);
    expect(run.table.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'r', status: RUNNING },
      data: { status: STOPPING },
    });
    expect(run.telegram.sendEnd).not.toHaveBeenCalled();
  });
});

describe('closeLost', () => {
  it('ends every lost one, also when another one breaks', async () => {
    const run = setup();
    run.table.findMany.mockResolvedValue([
      { id: 'broken', status: RUNNING },
      { id: 'stopping', status: STOPPING },
      { id: 'queued', status: QUEUED },
    ]);
    run.telegram.recipient
      .mockRejectedValueOnce(new Error('db'))
      .mockResolvedValue(null);
    expect(await run.service.closeLost(NOW)).toBe(2);
    expect(
      run.table.updateMany.mock.calls.map(([call]) => call as object),
    ).toMatchObject([
      { where: { id: 'stopping' }, data: { status: STOPPED } },
      {
        where: { id: 'queued', status: { in: [QUEUED] } },
        data: { status: FAILED, errorCode: 'LOST' },
      },
    ]);
  });

  it('waits longer than an answer may take', async () => {
    const run = setup();
    await run.service.closeLost(NOW);
    expect(run.table.findMany.mock.calls[0][0]).toMatchObject({
      where: {
        OR: [
          { startedAt: { lt: new Date('2026-12-24T09:58:30Z') } },
          { createdAt: { lt: new Date('2026-12-24T09:55:00Z') } },
        ],
      },
    });
  });
});

it('take: only a waiting one', async () => {
  expect(await setup({ changed: 0 }).service.take('r')).toBeNull();
  const run = setup();
  expect(await run.service.take('r')).toMatchObject({ id: 'r' });
  expect(run.written().where).toEqual({ id: 'r', status: QUEUED });
});

it.each([
  ['the last ones', null, NOW, '2026-12-24T08:00:00Z'],
  [
    'up to the message of the button',
    new Date('2026-12-20T09:00:00Z'),
    new Date('2026-12-20T09:00:00Z'),
    '2026-12-20T07:00:00Z',
  ],
])('history: %s, the oldest first', async (_, talkUntil, until, from) => {
  const run = setup();
  run.table.findMany.mockResolvedValue([
    { id: 'new', talkUntil: null },
    { id: 'old', talkUntil: null },
  ]);
  const rows = await run.service.history({
    userId: 'u',
    brandId: 'b',
    createdAt: NOW,
    talkUntil,
  });
  expect(rows.map(({ id }) => id)).toEqual(['old', 'new']);
  expect(run.table.findMany.mock.calls[0][0]).toMatchObject({
    where: {
      userId: 'u',
      brandId: 'b',
      status: DONE,
      createdAt: { gte: new Date(from), lte: until },
    },
  });
});

describe('history through buttons', () => {
  const at = (time: string) => new Date(`2026-12-23T${time}:00Z`);
  const said = (
    id: string,
    createdAt: Date,
    talkUntil: Date | null = null,
  ) => ({
    id,
    createdAt,
    talkUntil,
  });
  const talk = async (
    rows: ReturnType<typeof said>[],
    request: { createdAt: Date; talkUntil: Date | null },
  ) => {
    const run = setup();
    run.table.findMany.mockImplementation(async ({ where, take }) =>
      rows
        .filter(
          ({ createdAt }) =>
            createdAt >= where.createdAt.gte &&
            createdAt <= where.createdAt.lte,
        )
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, take),
    );
    const found = await run.service.history({
      userId: 'u',
      brandId: 'b',
      ...request,
    });
    return found.map(({ id }) => id);
  };
  const anna = said('Анна', new Date('2026-12-21T09:00:00Z'));
  const olga = said('Ольга', at('12:00'), anna.createdAt);

  it('the second button and the words after it keep a talk of another day', async () => {
    await expect(
      talk([anna, olga], { createdAt: at('12:01'), talkUntil: at('12:00') }),
    ).resolves.toEqual(['Анна', 'Ольга']);
    await expect(
      talk([anna, olga], { createdAt: at('12:05'), talkUntil: null }),
    ).resolves.toEqual(['Анна', 'Ольга']);
  });

  it('another client named in between is not in the talk', async () => {
    const first = said('Анна', at('10:00'));
    const other = said('Пётр', at('10:05'));
    const button = said('Ольга', at('10:10'), first.createdAt);
    await expect(
      talk([first, other, button], {
        createdAt: at('10:11'),
        talkUntil: button.createdAt,
      }),
    ).resolves.toEqual(['Анна', 'Ольга']);
  });
});

it('erases old texts but keeps the counted requests', async () => {
  const { service, actions, written } = setup();
  await service.eraseOldTexts(NOW);
  const before = new Date('2026-11-24T10:00:00Z');
  expect(actions.eraseOld).toHaveBeenCalledWith(before);
  expect(written()).toEqual({
    where: { createdAt: { lt: before }, text: { not: null } },
    data: {
      text: null,
      answer: null,
      choices: [],
      records: Prisma.DbNull,
      link: Prisma.DbNull,
    },
  });
});

describe('waiting', () => {
  const recent = new Date('2026-12-24T09:51:00Z');
  const old = new Date('2026-12-24T09:49:00Z');
  const done = {
    brandId: 'b',
    choices: [],
    status: DONE,
    finishedAt: recent,
    answer: 'Завтра Анна.',
    clarifies: false,
    action: null,
  };
  const words = {
    kind: AssistantWaitingKind.WORDS,
    brandId: 'b',
    actionId: null,
    openedSince: false,
  };
  const answering = {
    kind: AssistantWaitingKind.ANSWERING,
    brandId: 'b',
    actionId: null,
    openedSince: false,
  };
  const press = {
    kind: AssistantWaitingKind.PRESS,
    brandId: 'b',
    actionId: 'a',
    openedSince: false,
  };
  const action = { id: 'a', status: AssistantActionStatus.WAITING };
  const dropped = { id: 'a', status: AssistantActionStatus.DROPPED };

  it.each([
    ['nothing was asked', null, null],
    ['the answer is being made', { ...done, status: RUNNING }, answering],
    ['a plain answer', done, { ...words, kind: null }],
    ['a question with buttons', { ...done, clarifies: true }, words],
    ['a list that is not over', { ...done, choices: ['Показать ещё'] }, words],
    ['a question in words', { ...done, answer: 'К кому?' }, words],
    ['an old question', { ...done, answer: 'К кому?', finishedAt: old }, null],
    ['an offered action', { ...done, answer: 'Записать?', action }, press],
    ['a closed one', { ...done, answer: 'Записать?', action: dropped }, null],
  ])('%s', async (_, last, waits) => {
    const { service, table } = setup();
    table.findFirst.mockResolvedValue(last);
    expect(await service.waiting('u', NOW)).toEqual(waits);
  });

  it.each([
    ['the answer', { ...done, clarifies: true }, recent],
    [
      'the question while it is answered',
      { ...done, status: RUNNING, createdAt: old, finishedAt: null },
      old,
    ],
  ])('says a screen was opened after %s', async (_, last, since) => {
    const { service, table, telegram } = setup();
    table.findFirst.mockResolvedValue(last);
    telegram.openedSince.mockResolvedValue(true);
    expect(await service.waiting('u', NOW)).toMatchObject({
      openedSince: true,
    });
    expect(telegram.openedSince).toHaveBeenCalledWith('u', since);
  });
});

describe('an answer of no use', () => {
  const useless = { ...answer, choices: [], isFree: true };

  it.each([
    ['p', false],
    [null, true],
  ])(
    'period %s: is not counted, the next is free: %s',
    async (period, free) => {
      const run = setup({ period });
      await run.service.finish('r', { status: DONE, answer: useless }, spent);
      expect(run.written().data).toMatchObject({
        period: null,
        nextIsFree: free,
        answer: 'Трое',
      });
      expect(run.allowance.release).toHaveBeenCalledTimes(period ? 1 : 0);
    },
  );
});

describe('replace', () => {
  it('takes what is being answered, without a word in the chat', async () => {
    const run = setup();
    const active = { id: 'r' };
    run.table.updateManyAndReturn
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([active])
      .mockResolvedValue([]);
    const tx = { assistantRequest: run.table };
    expect(await inTransaction(tx, () => run.service.replace('u', 'b'))).toBe(
      active,
    );
    expect(run.table.updateManyAndReturn).toHaveBeenLastCalledWith({
      where: {
        userId: 'u',
        brandId: 'b',
        status: { in: [QUEUED, RUNNING] },
      },
      data: { status: REPLACED, finishedAt: expect.any(Date) as Date },
    });
    expect(run.table.updateMany.mock.calls).toEqual([
      [expect.objectContaining({ where: { userId: 'u', status: STOPPING } })],
      [{ where: { id: 'r' }, data: { period: null } }],
    ]);
    expect(run.telegram.sendEnd).not.toHaveBeenCalled();
    expect(
      await inTransaction(tx, () => run.service.replace('u', 'b')),
    ).toBeNull();
  });

  it('one about another business is stopped aloud', async () => {
    const run = setup();
    const other = { id: 'other', brandId: 'x' };
    run.table.updateManyAndReturn.mockReset().mockResolvedValueOnce([other]);
    const tx = { assistantRequest: run.table };
    expect(
      await inTransaction(tx, () => run.service.replace('u', 'b')),
    ).toBeNull();
    expect(run.telegram.sendEnd).toHaveBeenCalledExactlyOnceWith(
      other,
      expect.anything(),
    );
    expect(run.allowance.release).not.toHaveBeenCalled();
  });

  it.each([
    ['never ran: its place goes back', null, 1],
    ['was being answered: it is counted', NOW, 0],
  ])('the other one %s', async (_, startedAt, released) => {
    const run = setup();
    run.table.updateManyAndReturn
      .mockReset()
      .mockResolvedValueOnce([
        { id: 'other', brandId: 'x', period: '2026-12', startedAt },
      ]);
    const tx = { assistantRequest: run.table };
    await inTransaction(tx, () => run.service.replace('u', 'b'));
    expect(run.allowance.release).toHaveBeenCalledTimes(released);
  });

  it('what it cost is kept', async () => {
    const run = setup({ changed: 0 });
    await run.service.finish('r', { status: STOPPED }, spent);
    expect(run.table.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'r', status: { in: [REPLACED, STOPPED] } },
      data: spent,
    });
  });
});

describe('takeFreeWords', () => {
  const asked = {
    id: 'r',
    brandId: 'b',
    finishedAt: new Date('2026-12-24T09:55:00Z'),
    nextIsFree: true,
  };

  it.each([
    ['right after the question', asked, false, true],
    ['nothing was asked', null, false, false],
    ['it was free already', { ...asked, nextIsFree: false }, false, false],
    ['another business', { ...asked, brandId: 'x' }, false, false],
    [
      'long ago',
      { ...asked, finishedAt: new Date('2026-12-24T09:40:00Z') },
      false,
      false,
    ],
    ['a screen was opened since', asked, true, false],
  ])('%s', async (_, last, opened, free) => {
    const run = setup();
    run.table.findFirst.mockResolvedValue(last);
    run.telegram.openedSince.mockResolvedValue(opened);
    const tx = { assistantRequest: run.table };
    expect(
      await inTransaction(tx, () => run.service.takeFreeWords('u', 'b', NOW)),
    ).toBe(free);
  });
});
