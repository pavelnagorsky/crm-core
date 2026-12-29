import { PrismaPg } from '@prisma/adapter-pg';
import {
  AiFeature,
  ClientBotAuthor,
  ClientBotMessageStatus,
  PrismaClient,
} from '@prisma/client';
import { addMinutes, addSeconds, subMinutes } from 'date-fns';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { AiAllowanceService } from '../src/modules/ai-allowance/services/ai-allowance.service.js';
import { ClientBotEventType } from '../src/modules/client-bot/enums/client-bot-event-type.enum.js';
import { clientScreen } from '../src/modules/client-bot/rules/client-screen.js';
import { ClientBotMessages } from '../src/modules/client-bot/services/client-bot-messages.service.js';
import { ClientBotQuestions } from '../src/modules/client-bot/services/client-bot-questions.service.js';
import { DialogSessions } from '../src/modules/client-bot-dialogs/services/dialog-sessions.service.js';
import { DialogIntake } from '../src/modules/client-bot-dialogs/services/dialog-intake.service.js';
import { DialogRequests } from '../src/modules/client-bot-dialogs/services/dialog-requests.service.js';

/**
 * Which words of a client wait for the bot, against a real PostgreSQL: an answer never leaves a question behind, two
 * workers never answer the same one, and a dialogue is paid for once. Rows are committed, since the races need several
 * connections, and go away with the brand. Needs a migrated database in TEST_DATABASE_URL.
 */
const url = process.env.TEST_DATABASE_URL;
const { RECEIVED, UNANSWERED } = ClientBotMessageStatus;
const MARK = 'client bot questions e2e';
const PERIOD = 'e2e';
const SCOPE = { feature: AiFeature.CLIENT_BOOKING };
const APOLOGY = {
  screen: clientScreen({ lines: ['Не получилось ответить.'] }),
};
const PERSON = { isTest: false, isGuest: false, guestCapOff: false };

describe.skipIf(!url)('Questions to the bot of a salon', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  const uses = new AiAllowanceService(
    testDb(db),
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const allowance = {
    dialogStop: () => Promise.resolve(null),
    testStop: () => Promise.resolve(null),
    takeDialog: async (brand: string, _: unknown) => {
      const scope = { brandId: brand, ...SCOPE };
      await uses.takeOne(scope, PERIOD, 100);
      return { period: PERIOD, refusal: null };
    },
    returnDialog: (brand: string, _: unknown) =>
      uses.release({ brandId: brand, ...SCOPE }, PERIOD),
  };
  const jobs = { send: vi.fn(async () => undefined) };
  const sender = { deliver: vi.fn(async () => undefined) };
  const messages = new ClientBotMessages(
    testDb(db),
    jobs as never,
    sender as never,
    { codeFor: async () => null } as never,
  );
  vi.spyOn(messages, 'deliver').mockResolvedValue(undefined as never);
  const questions = new ClientBotQuestions(testDb(db));
  const dialogs = new DialogSessions(testDb(db), allowance as never, questions);
  const requests = new DialogRequests(testDb(db), dialogs, questions, messages);
  const queue = { send: vi.fn(async (..._args: unknown[]) => undefined) };
  const intake = new DialogIntake(
    testDb(db),
    queue as never,
    requests,
    questions,
    messages,
  );

  let brandId: string;
  let botId: string;
  let chat: { id: string; botId: string; brandId: string };

  beforeAll(async () => {
    brandId = (await db.brand.create({ data: { name: MARK } })).id;
    const bot = await db.clientBot.create({
      data: {
        brandId,
        telegramBotId: BigInt(Date.now()),
        username: 'questions_e2e_bot',
        tokenCipher: 'none',
      },
    });
    botId = bot.id;
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    await db.aiAllowanceUse.deleteMany({ where: { brandId } });
    await db.clientBotChat.deleteMany({ where: { botId } });
    const { id } = await db.clientBotChat.create({
      data: { botId, telegramUserId: 1n, name: 'Анна' },
    });
    chat = { id, botId, brandId };
  });

  afterAll(async () => {
    await db.brand.deleteMany({ where: { name: MARK } });
    await db.$disconnect();
  });

  async function write(text: string, createdAt = new Date()): Promise<string> {
    const { id } = await db.clientBotMessage.create({
      data: {
        chatId: chat.id,
        author: ClientBotAuthor.CLIENT,
        kind: ClientBotEventType.TEXT.toUpperCase(),
        text,
        status: RECEIVED,
        createdAt,
      },
    });
    return id;
  }

  async function ask(text: string): Promise<Date> {
    const now = new Date();
    await intake.ask(chat.id, await write(text, now), now);
    return (await answerAt())!;
  }

  const answerAt = async () =>
    (await db.clientBotChat.findUniqueOrThrow({ where: { id: chat.id } }))
      .answerAt;

  const waiting = async () =>
    (
      await db.clientBotMessage.findMany({
        where: { chatId: chat.id, status: UNANSWERED },
        orderBy: { createdAt: 'asc' },
      })
    ).map(({ text }) => text);

  const spent = async () =>
    (await db.aiAllowanceUse.findFirst({ where: { brandId } }))?.used ?? 0;

  const open = (at: Date) => dialogs.open(chat, at, PERSON, new Date());

  async function opened(at: Date) {
    const result = await open(at);
    if (!result || 'refusal' in result) throw new Error('not opened');
    return result;
  }

  it('answers a question once and takes one dialogue', async () => {
    const at = await ask('Сколько стоит стрижка?');
    const { request } = await opened(at);
    expect(await answerAt()).toBeNull();
    expect(await waiting()).toEqual(['Сколько стоит стрижка?']);

    expect(await requests.startSending(request, new Date())).toBe(true);
    await requests.finish(request, {}, new Date());
    expect(await waiting()).toEqual([]);
    expect(await spent()).toBe(1);

    const next = await opened(await ask('А завтра?'));
    expect(next.dialog.id).toBe(request.dialogId);
    expect(await spent()).toBe(1);
  });

  it('lets one of two workers take the question', async () => {
    const at = await ask('Можно на завтра?');
    const both = await Promise.all([open(at), open(at)]);
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await spent()).toBe(1);
  });

  it('stops the answer for a newer message and keeps both', async () => {
    const { request } = await opened(await ask('Можно на завтра?'));
    const at = await ask('Нет, лучше в пятницу');
    expect(await requests.shouldStop(request.id)).toBe(true);
    expect(await requests.startSending(request, new Date())).toBe(false);
    await requests.leave(request.id);

    expect(await waiting()).toEqual([
      'Можно на завтра?',
      'Нет, лучше в пятницу',
    ]);
    const again = await opened(at);
    expect(again.dialog.id).toBe(request.dialogId);
    expect(await spent()).toBe(1);
  });

  it('either sends the answer or stops it, whatever comes first', async () => {
    for (let round = 0; round < 10; round++) {
      const { request } = await opened(await ask(`Вопрос ${round}`));
      const [isSending] = await Promise.all([
        requests.startSending(request, new Date()),
        ask(`Ещё ${round}`),
      ]);
      expect(await requests.shouldStop(request.id)).toBe(!isSending);
      if (isSending) await requests.finish(request, {}, request.createdAt);
      else await requests.leave(request.id);
      expect(await waiting()).toContain(`Ещё ${round}`);
      await db.$transaction((tx) =>
        inTransaction(tx, () => questions.drop(chat.id)),
      );
    }
  });

  it('leaves words written during the sending for the next answer', async () => {
    const { request } = await opened(await ask('Где вы находитесь?'));
    await requests.startSending(request, new Date());
    const read = new Date();
    await write('пауза', addSeconds(read, -1));
    const at = addSeconds(read, 3);
    await intake.ask(
      chat.id,
      await write('А парковка есть?', addSeconds(read, 1)),
      at,
    );
    await requests.finish(request, {}, read);
    expect(await waiting()).toEqual(['А парковка есть?']);
    expect(await answerAt()).not.toBeNull();
  });

  it('gives the dialogue back when the first answer has failed', async () => {
    const { request } = await opened(await ask('Привет, есть время?'));
    await requests.fail(request, 'MODEL_FAILED', APOLOGY);
    expect(await spent()).toBe(0);
    await requests.fail(request, 'MODEL_FAILED', APOLOGY);
    expect(await spent()).toBe(0);
    expect(
      await db.clientBotMessage.count({
        where: { chatId: chat.id, author: ClientBotAuthor.BOT },
      }),
    ).toBe(1);
  });

  it.each(['after the answer', 'after the failure'])(
    'says nothing when a person has answered meanwhile: %s',
    async (when) => {
      const { request } = await opened(await ask('Можно с собакой?'));
      await db.$transaction((tx) =>
        inTransaction(tx, () => questions.drop(chat.id)),
      );
      if (when === 'after the answer')
        expect(await requests.startSending(request, new Date())).toBe(false);
      else await requests.fail(request, 'MODEL_FAILED', APOLOGY);
      expect(
        await db.clientBotMessage.count({
          where: { chatId: chat.id, author: ClientBotAuthor.BOT },
        }),
      ).toBe(0);
    },
  );

  it('keeps the question until the person gives the phone', async () => {
    const at = await ask('Запишите меня на завтра');
    await intake.askFirst(chat.id, at, APOLOGY);
    expect(await answerAt()).toBeNull();
    expect(await waiting()).toEqual(['Запишите меня на завтра']);

    expect(await intake.resume(chat.id)).toBe(true);
    expect(await open((await answerAt())!)).not.toBeNull();
  });

  it('has nothing to resume after the answer', async () => {
    await intake.answer(chat.id, await ask('Здравствуйте'), APOLOGY);
    expect(await waiting()).toEqual([]);
    expect(await intake.resume(chat.id)).toBe(false);
  });

  it('gives back the words the people of the salon have left, and only those', async () => {
    const taken = new Date();
    await write('Старое', subMinutes(taken, 5));
    await write('Перезвоните мне', addSeconds(taken, 1));
    await db.$transaction((tx) =>
      inTransaction(tx, () => questions.giveBack(chat.id, taken, new Date())),
    );
    expect(await waiting()).toEqual(['Перезвоните мне']);
    expect(await open((await answerAt())!)).not.toBeNull();
  });

  it('finds a question whose job is lost', async () => {
    const at = await ask('Вы работаете?');
    expect(await intake.requeueOverdue(addSeconds(at, 30))).toBe(0);
    queue.send.mockClear();
    await intake.requeueOverdue(addMinutes(at, 2));
    expect(queue.send).toHaveBeenCalledWith(
      { chatId: chat.id, answerAt: at.toISOString() },
      expect.any(Date),
    );
  });

  it('gives back a dialogue whose answer was stopped for good, once', async () => {
    const { request, dialog } = await opened(await ask('Есть время?'));
    await requests.leave(request.id);
    await db.clientBotDialog.update({
      where: { id: dialog.id },
      data: { startedAt: subMinutes(new Date(), 20) },
    });
    await Promise.all([dialogs.giveBackLeft(), dialogs.giveBackLeft()]);
    expect(await spent()).toBe(0);
    const { returnedAt } = await db.clientBotDialog.findUniqueOrThrow({
      where: { id: dialog.id },
    });
    expect(returnedAt).not.toBeNull();
  });
});
