import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DialogRefusal } from '../enums/dialog-refusal.enum.js';
import { NOW, linesOf, place, step } from '../testing/fixtures.js';
import { DialogTurns } from './dialog-turns.service.js';

const at = new Date(NOW.getTime() - 1000);
const JOB = { chatId: 'chat', answerAt: at.toISOString() };
const REQUEST = {
  id: 'request',
  chatId: 'chat',
  dialogId: 'dialog',
  createdAt: at,
  sendingAt: null as Date | null,
};

/** Everything around the turns; a test changes what it is about. */
function setUp() {
  const chat = { ...step().chat, answerAt: at };
  const act = vi.fn();
  const question = {
    step: step(),
    answerAt: at,
    guest: { phone: '375291234567' },
    place: place(),
    places: [place()],
    talk: { before: [], fresh: ['маникюр'], until: at },
  };
  const mocks = {
    chats: { findById: vi.fn().mockResolvedValue(chat) },
    messages: { hasSaid: vi.fn().mockResolvedValue(false) },
    settings: { of: vi.fn().mockResolvedValue({ guestCapOff: false }) },
    places: { open: vi.fn().mockResolvedValue([place()]) },
    gate: {
      pass: vi.fn().mockResolvedValue(question),
      refuse: vi.fn(),
      isOthers: vi.fn().mockResolvedValue(false),
    },
    dialogs: { open: vi.fn().mockResolvedValue({ request: REQUEST }) },
    requests: {
      isBusy: vi.fn().mockResolvedValue(false),
      startSending: vi.fn().mockResolvedValue(true),
      finish: vi.fn(),
      fail: vi.fn(),
      leave: vi.fn(),
    },
    contexts: { of: vi.fn().mockResolvedValue({}) },
    answerer: { answer: vi.fn().mockResolvedValue({ act }) },
    signals: {
      start: vi.fn().mockReturnValue({
        signal: new AbortController().signal,
        errorCode: vi.fn(() => 'FAILED' as string | null),
        end: vi.fn(),
      }),
    },
    model: { name: 'model' },
    spendings: { record: vi.fn() },
    conversations: { ask: vi.fn() },
    talks: { read: vi.fn().mockResolvedValue(question.talk) },
  };
  const turns = new DialogTurns(
    ...(Object.values(mocks) as unknown as ConstructorParameters<
      typeof DialogTurns
    >),
  );
  return { ...mocks, question, act, turns };
}

describe('DialogTurns', () => {
  let my: ReturnType<typeof setUp>;
  beforeEach(() => {
    my = setUp();
  });
  const run = (job = JOB) => my.turns.answer(job, NOW);
  const apology = () =>
    linesOf(
      my.requests.fail.mock.lastCall![2] as Parameters<typeof linesOf>[0],
    );

  it('answers, then closes the request', async () => {
    expect(await run()).toBe(true);
    expect(my.act).toHaveBeenCalledTimes(1);
    expect(my.requests.finish).toHaveBeenCalledWith(
      REQUEST,
      { act: my.act },
      at,
      expect.objectContaining({ model: 'model' }),
    );
    expect(my.act.mock.invocationCallOrder[0]).toBeLessThan(
      my.requests.finish.mock.invocationCallOrder[0],
    );
  });

  it('leaves an old job to the newer one', async () => {
    await run({ ...JOB, answerAt: NOW.toISOString() });
    expect(my.gate.pass).not.toHaveBeenCalled();
  });

  it('comes back while the previous answer is being stopped', async () => {
    my.requests.isBusy.mockResolvedValue(true);
    expect(await run()).toBe(false);
    expect(my.gate.pass).not.toHaveBeenCalled();
  });

  it('opens no dialogue when the server has answered itself', async () => {
    my.gate.pass.mockResolvedValue(null);
    await run();
    expect(my.dialogs.open).not.toHaveBeenCalled();
  });

  it('does not ask the model after a refusal', async () => {
    my.dialogs.open.mockResolvedValue({ refusal: DialogRefusal.BUTTONS });
    await run();
    expect(my.gate.refuse).toHaveBeenCalledWith(
      DialogRefusal.BUTTONS,
      my.question,
    );
    expect(my.answerer.answer).not.toHaveBeenCalled();
  });

  it('does nothing when the question has moved on', async () => {
    my.dialogs.open.mockResolvedValue(null);
    await run();
    expect(my.answerer.answer).not.toHaveBeenCalled();
  });

  it.each([
    ['a person has come', () => my.gate.isOthers.mockResolvedValue(true)],
    [
      'a newer message has come',
      () => my.requests.startSending.mockResolvedValue(false),
    ],
  ])('sends nothing when %s meanwhile', async (_, arrange) => {
    arrange();
    await run();
    expect(my.act).not.toHaveBeenCalled();
    expect(my.requests.leave).toHaveBeenCalled();
    expect(my.requests.fail).not.toHaveBeenCalled();
  });

  it('says nothing about an answer it has stopped itself', async () => {
    my.answerer.answer.mockRejectedValue(new Error('aborted'));
    my.signals.start().errorCode.mockReturnValue(null);
    await run();
    expect(my.requests.leave).toHaveBeenCalled();
    expect(my.requests.fail).not.toHaveBeenCalled();
  });

  it('passes a complaint on when the model has failed', async () => {
    my.question.talk.fresh = ['Верните деньги'];
    my.answerer.answer.mockRejectedValue(new Error('no model'));
    await run();
    expect(my.conversations.ask).toHaveBeenCalledOnce();
    expect(my.requests.fail.mock.lastCall![2]).toBeNull();
  });

  it('passes a complaint on when the ending fails', async () => {
    my.question.talk.fresh = ['Верните деньги'];
    my.act.mockRejectedValue(new Error('no slots'));
    await run();
    expect(my.conversations.ask).toHaveBeenCalledOnce();
    expect(my.requests.fail.mock.lastCall![2]).toBeNull();
  });

  it('apologises for a failure of the model', async () => {
    my.answerer.answer.mockRejectedValue(new Error('no model'));
    await run();
    expect(my.requests.fail).toHaveBeenCalledWith(
      REQUEST,
      'FAILED',
      expect.anything(),
      expect.objectContaining({ until: at }),
    );
    expect(apology()).toContain('Не получилось');
  });

  it('apologises when the ending itself fails', async () => {
    my.act.mockRejectedValue(new Error('no slots'));
    await run();
    expect(apology()).toContain('Не получилось');
    expect(my.requests.finish).not.toHaveBeenCalled();
  });

  describe('after a crash', () => {
    const giveUp = (sendingAt: Date | null = null) =>
      my.turns.giveUp({ ...REQUEST, sendingAt } as never);

    it('apologises', async () => {
      await giveUp();
      expect(apology()).toContain('Не получилось');
    });

    it('passes a complaint on', async () => {
      my.question.talk.fresh = ['Верните деньги'];
      await giveUp();
      expect(my.conversations.ask).toHaveBeenCalledOnce();
      expect(my.requests.fail.mock.lastCall![2]).toBeNull();
    });

    it('does not apologise for an answer that was sent', async () => {
      my.messages.hasSaid.mockResolvedValue(true);
      await giveUp(NOW);
      expect(my.requests.fail).not.toHaveBeenCalled();
      expect(my.requests.finish).toHaveBeenCalled();
    });

    it('is silent while a person leads', async () => {
      my.gate.isOthers.mockResolvedValue(true);
      await giveUp();
      expect(my.requests.fail).not.toHaveBeenCalled();
      expect(my.requests.leave).toHaveBeenCalled();
    });
  });
});
