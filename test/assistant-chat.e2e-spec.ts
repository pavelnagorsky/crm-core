import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  AiFeature,
  AssistantActionStatus,
  AssistantRequestStatus,
  PrismaClient,
} from '@prisma/client';
import { testDb } from '../src/shared/database/transactions/testing/test-database.js';
import { AiAllowanceService } from '../src/modules/ai-allowance/services/ai-allowance.service.js';
import { AiNoticesService } from '../src/modules/ai-allowance/services/ai-notices.service.js';
import { AiSpendingService } from '../src/modules/ai-allowance/services/ai-spending.service.js';
import { AssistantAsk } from '../src/modules/assistant-chat/interfaces/assistant-question.interface.js';
import { AssistantActionsService } from '../src/modules/assistant-chat/services/assistant-actions.service.js';
import { AssistantAskService } from '../src/modules/assistant-chat/services/assistant-ask.service.js';
import { AssistantRequestsService } from '../src/modules/assistant-chat/services/assistant-requests.service.js';
import { TokenPayloadDto } from '../src/modules/auth/dto/token-payload.dto.js';

/**
 * Questions to the AI against a real PostgreSQL: whatever comes at once, a person has one question at a time, every
 * question is counted once, one that gave nothing is given back once, and an action is done once. Needs a migrated
 * database in TEST_DATABASE_URL. The requests need separate transactions, so the rows are really created and are
 * deleted after every test.
 */
const url = process.env.TEST_DATABASE_URL;
const PERIOD = '2030-01-01';
const LIMIT = 3;
const { DONE, FAILED, QUEUED, RUNNING } = AssistantRequestStatus;
const spent = {
  steps: 1,
  inputTokens: 1,
  outputTokens: 1,
  cost: 0.000001,
  model: 'm',
};

describe.skipIf(!url)('questions to the AI on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url, max: 10 }),
  });
  const access = {
    on: true,
    period: PERIOD,
    limit: LIMIT,
    renewsOn: null,
  };
  const publish = vi.fn();
  const spendings = new AiSpendingService(
    testDb(db),
    { get: async () => ({ aiDailySpendingLimit: 1_000 }) } as never,
    { publish } as never,
    { tryAcquire: async () => true },
  );
  const allowance = new AiAllowanceService(
    testDb(db),
    {
      aiAccess: async () => access,
    } as never,
    { enabled: true } as never,
    new AiNoticesService({ publish } as never, testDb(db)),
    spendings,
  );
  const execute = vi.fn();
  const redrawEnd = vi.fn();
  const contexts = {
    assertOpenBrand: async () => undefined,
    build: async () => ({ ctx: {}, personName: 'Ольга' }),
  };
  const actions = new AssistantActionsService(
    testDb(db),
    contexts as never,
    { execute } as never,
    { redrawEnd } as never,
  );
  const requests = new AssistantRequestsService(
    testDb(db),
    allowance,
    actions,
    { recipient: async () => null, openedSince: async () => false } as never,
  );
  const asking = new AssistantAskService(
    testDb(db),
    contexts as never,
    allowance,
    {} as never,
    actions,
    requests,
    { send: async () => undefined } as never,
    { tryAcquire: async () => true } as never,
  );
  const worlds: { userId: string; brandId: string }[] = [];

  beforeEach(() => vi.resetAllMocks());
  afterEach(async () => {
    for (const { userId, brandId } of worlds.splice(0)) {
      await db.aiSpendingDaily.deleteMany({ where: { brandId } });
      await db.brand.deleteMany({ where: { id: brandId } });
      await db.user.deleteMany({ where: { id: userId } });
    }
  });
  afterAll(() => db.$disconnect());

  async function seed() {
    const world = { userId: randomUUID(), brandId: randomUUID() };
    worlds.push(world);
    const { userId, brandId } = world;
    await db.user.create({
      data: { id: userId, email: `assistant-${userId}@klendo.test` },
    });
    await db.brand.create({ data: { id: brandId, name: 'STUDIO 12' } });
    const user = { sub: userId, permissions: {} } as TokenPayloadDto;
    return {
      ...world,
      ask: (
        ask: AssistantAsk = { kind: 'text', brandId, text: 'Кто завтра?' },
        externalId: string = randomUUID(),
      ) => asking.ask(user, { externalId, ask }),
      used: async () =>
        (
          await db.aiAllowanceUse.findUnique({
            where: {
              brandId_feature_period: {
                brandId,
                feature: AiFeature.TEAM_ASSISTANT,
                period: PERIOD,
              },
            },
          })
        )?.used ?? 0,
    };
  }

  const answered = (id: string, clarifies = false) =>
    requests.finish(
      id,
      {
        status: DONE,
        answer: { text: 'К кому?', choices: ['Ольга'], clarifies },
      },
      spent,
    );

  it('different questions at once: one waits for the answer and is counted, the others join it', async () => {
    const { ask, used, userId } = await seed();
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () => ask()),
    );
    for (const result of results)
      if (result.status === 'rejected')
        expect(result.reason).toMatchObject({ errorCode: 'AI_BUSY' });
    const rows = await db.assistantRequest.findMany({ where: { userId } });
    const taken = results.filter(({ status }) => status === 'fulfilled');
    expect(rows).toHaveLength(taken.length);
    const waiting = rows.filter(({ status }) => status === QUEUED);
    expect(waiting).toHaveLength(1);
    // Nobody's words are lost on the way.
    expect(waiting[0].text?.match(/Кто завтра\?/g)).toHaveLength(taken.length);
    expect(await used()).toBe(1);
  });

  it('the same message at once: one question for everybody', async () => {
    const { ask, used } = await seed();
    const externalId = randomUUID();
    const rows = await Promise.all(
      Array.from({ length: 5 }, () => ask(undefined, externalId)),
    );
    expect(new Set(rows.map(({ id }) => id)).size).toBe(1);
    expect(await used()).toBe(1);
  });

  it('a clarifying answer promises one free press, not two', async () => {
    const { ask, used } = await seed();
    const { id } = await ask();
    await requests.take(id);
    await answered(id, true);
    const press: AssistantAsk = { kind: 'choice', requestId: id, index: 0 };
    const first = await ask(press);
    expect(first).toMatchObject({ text: 'Ольга', period: null });
    // The model reads that it asked, also when the free press is used up.
    expect(await requests.history(first)).toMatchObject([
      { id, clarifies: true, nextIsFree: false },
    ]);
    expect(await used()).toBe(1);
    await requests.take(first.id);
    await answered(first.id, true);
    expect((await ask(press)).period).toBe(PERIOD);
    expect(await used()).toBe(2);
  });

  it('refuses over the limit and leaves nothing behind', async () => {
    const { ask, used, userId, brandId } = await seed();
    for (let count = 0; count < LIMIT; count++) {
      const { id } = await ask();
      await requests.take(id);
      await answered(id);
    }
    await expect(ask()).rejects.toMatchObject({
      errorCode: 'AI_ALLOWANCE_OVER',
    });
    expect(await used()).toBe(LIMIT);
    // The last request tells the owners once.
    expect(publish).toHaveBeenCalledTimes(1);
    expect(await db.aiNotice.findMany({ where: { brandId } })).toMatchObject([
      { kind: 'REQUESTS_OVER', subject: `${PERIOD}:${LIMIT}` },
    ]);
    expect(await db.assistantRequest.count({ where: { userId } })).toBe(LIMIT);
  });

  it('money spent at once adds up', async () => {
    const { brandId } = await seed();
    const scope = { brandId, feature: AiFeature.TEAM_ASSISTANT };
    await Promise.all(
      Array.from({ length: 8 }, () => spendings.record(scope, spent)),
    );
    const [row] = await db.aiSpendingDaily.findMany({ where: { brandId } });
    expect(row).toMatchObject({ requests: 8, inputTokens: 8 });
    expect(Number(row.cost)).toBeCloseTo(0.000008);
  });

  it('a failure is given back once, whoever ends it', async () => {
    const { ask, used } = await seed();
    const { id } = await ask();
    await requests.take(id);
    const failed = { status: FAILED, errorCode: 'X' };
    const ends = await Promise.all(
      Array.from({ length: 4 }, () => requests.finish(id, failed, spent)),
    );
    expect(ends.filter(Boolean)).toHaveLength(1);
    expect(await used()).toBe(0);
    // The person may ask at once.
    expect(await ask({ kind: 'retry', requestId: id })).toMatchObject({
      text: 'Кто завтра?',
    });
  });

  async function offered(ask: () => Promise<{ id: string }>) {
    const { id } = await ask();
    await requests.take(id);
    const preview = {
      titles: { ask: 'Записать?' },
      confirm: [{ label: 'Записать', danger: false }],
    };
    await requests.finish(
      id,
      {
        status: DONE,
        answer: {
          text: 'Записать?',
          choices: [],
          clarifies: false,
          action: {
            tool: 'create_booking',
            input: { a: 1 },
            preview: preview as never,
            rest: null,
          },
        },
      },
      spent,
    );
    return { id, action: (await actions.findByRequest(id))! };
  }

  const statusOf = async (requestId: string) =>
    (await actions.findByRequest(requestId))?.status;

  it('an action pressed twice at once is done once', async () => {
    const { ask, userId } = await seed();
    const { id, action } = await offered(ask);
    let done = () => {};
    execute.mockImplementation(
      () =>
        new Promise((resolve) => {
          done = () => resolve({ text: 'ok' });
        }),
    );
    const presses = Promise.all([
      actions.confirm(userId, action.id, 0),
      actions.confirm(userId, action.id, 0),
      actions.confirm(userId, action.id, 0),
    ]);
    await vi.waitFor(() => expect(execute).toHaveBeenCalled());
    // The slow one holds the others only until the row is taken.
    await vi.waitFor(async () =>
      expect((await actions.findByRequest(id))?.status).toBe(
        AssistantActionStatus.RUNNING,
      ),
    );
    done();
    await presses;
    expect(execute).toHaveBeenCalledOnce();
    expect((await actions.findByRequest(id))?.status).toBe(
      AssistantActionStatus.DONE,
    );
  });

  it('«нет» and the press at once: the action is done or dropped, never both', async () => {
    const { ask, userId } = await seed();
    const { id, action } = await offered(ask);
    execute.mockResolvedValue({ text: 'ok' });
    await Promise.all([
      actions.drop(userId, action.id),
      actions.confirm(userId, action.id, 0),
    ]);
    const isDone = (await statusOf(id)) === AssistantActionStatus.DONE;
    expect(execute).toHaveBeenCalledTimes(isDone ? 1 : 0);
    expect(redrawEnd).toHaveBeenCalledTimes(isDone ? 0 : 1);
  });

  it('an action stays offered when its card cannot be drawn again', async () => {
    const { ask, userId } = await seed();
    const { id, action } = await offered(ask);
    redrawEnd.mockRejectedValueOnce(new Error('queue'));
    await expect(actions.drop(userId, action.id)).rejects.toThrow('queue');
    expect(await statusOf(id)).toBe(AssistantActionStatus.WAITING);
  });

  it('waits for the last answer of the person, past a stopped question', async () => {
    const [person, other] = [await seed(), await seed()];
    const { userId, brandId, ask } = person;
    expect(await requests.waiting(userId)).toBeNull();
    const { action } = await offered(ask);
    const press = {
      kind: 'PRESS',
      brandId,
      actionId: action.id,
      openedSince: false,
    };
    await other.ask();
    expect(await requests.waiting(userId)).toEqual(press);
    const { draftId } = await ask();
    expect(await requests.waiting(userId)).toMatchObject({ kind: 'ANSWERING' });
    await requests.stop(userId, draftId);
    expect(await requests.waiting(userId)).toEqual(press);
  });

  it('an answer that comes together with «stop» ends the question once', async () => {
    const { ask, userId } = await seed();
    const { id, draftId } = await ask();
    expect(await requests.take(id)).toMatchObject({ status: RUNNING });
    await Promise.all([requests.stop(userId, draftId), answered(id)]);
    expect((await requests.find(id))?.status).toBe(DONE);
  });
});
