import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DialogRefusal } from '../enums/dialog-refusal.enum.js';
import { DialogQuestion } from '../interfaces/dialog-question.interface.js';
import { NOW, linesOf, place, step } from '../testing/fixtures.js';
import { DialogGate } from './dialog-gate.service.js';

const at = new Date(NOW.getTime() - 1000);
type Answer = Parameters<typeof linesOf>[0];

function setUp() {
  const mocks = {
    settings: { of: vi.fn().mockResolvedValue({ aiEnabled: true }) },
    guests: { of: vi.fn().mockResolvedValue({ isBanned: false }) },
    places: {
      open: vi.fn().mockResolvedValue([place()]),
      phoneOf: vi.fn().mockResolvedValue('+375 17 200-00-00'),
    },
    guide: { invite: vi.fn() },
    conversations: {
      isLed: vi.fn().mockResolvedValue(false),
      ask: vi.fn(),
      waitingAnswer: vi.fn().mockResolvedValue(null),
    },
    talks: {
      read: vi.fn().mockResolvedValue({
        before: [],
        fresh: ['маникюр'],
        lastId: 'words',
        until: at,
      }),
    },
    intake: {
      drop: vi.fn().mockResolvedValue(true),
      answer: vi.fn(),
      askFirst: vi.fn(),
    },
    own: { list: vi.fn() },
    messages: { lastKind: vi.fn().mockResolvedValue('ANSWER') },
    registry: { acceptsDialogs: vi.fn().mockResolvedValue(true) },
  };
  const gate = new DialogGate(
    ...(Object.values(mocks) as unknown as ConstructorParameters<
      typeof DialogGate
    >),
  );
  return { ...mocks, gate };
}

describe('DialogGate', () => {
  let my: ReturnType<typeof setUp>;
  beforeEach(() => {
    my = setUp();
  });
  const pass = (chat = {}) =>
    my.gate.pass({ ...step().chat, mutedAt: null, ...chat }, at, NOW);
  const said = (by: 'answer' | 'askFirst') =>
    linesOf(my.intake[by].mock.lastCall![2] as Answer);

  it('lets a question through', async () => {
    expect(await pass()).toMatchObject({
      answerAt: at,
      talk: { fresh: ['маникюр'] },
    });
    expect(my.intake.answer).not.toHaveBeenCalled();
  });

  it.each([
    ['a muted person', () => pass({ mutedAt: NOW })],
    [
      'a person somebody of the salon talks to',
      () => {
        my.conversations.isLed.mockResolvedValue(true);
        return pass();
      },
    ],
    [
      'an answered question',
      () => {
        my.talks.read.mockResolvedValue(null);
        return pass();
      },
    ],
  ])('says nothing to %s', async (_, run) => {
    expect(await run()).toBeNull();
    expect(my.intake.drop).toHaveBeenCalledWith('chat', at);
    expect(my.intake.answer).not.toHaveBeenCalled();
  });

  it('shows buttons when the AI is off', async () => {
    my.settings.of.mockResolvedValue({ aiEnabled: false });
    expect(await pass()).toBeNull();
    expect(said('answer')).toContain('Что сделать?');
  });

  describe('without the AI', () => {
    const write = (text: string) =>
      my.talks.read.mockResolvedValue({
        before: [],
        fresh: [text],
        lastId: 'words',
        until: at,
      });
    beforeEach(() => my.settings.of.mockResolvedValue({ aiEnabled: false }));

    it('lets the words go to the administrator by a button', async () => {
      await pass();
      const { screen } = my.intake.answer.mock.lastCall![2] as Answer;
      expect(screen.buttons.flat()).toContainEqual(
        expect.objectContaining({
          label: 'Передать администратору',
          press: { do: 'showAdmin', id: 'words' },
        }),
      );
    });

    it('shows own visits to one who cannot come', async () => {
      write('Не смогу прийти завтра');
      await pass();
      expect(my.own.list).toHaveBeenCalledOnce();
      expect(my.intake.answer).not.toHaveBeenCalled();
    });

    it('says once that the salon has the words', async () => {
      my.conversations.waitingAnswer.mockResolvedValue({
        kind: 'PASSED_ON',
        screen: { lines: ['Передал администратору.'] },
      });
      await pass();
      expect(said('answer')).toContain('Передал');

      my.messages.lastKind.mockResolvedValue('PASSED_ON');
      await pass();
      expect(my.intake.answer).toHaveBeenCalledOnce();
      expect(my.intake.drop).toHaveBeenCalledOnce();

      // «Опаздываю» after «отклеился»: the client knows, the team may have to hear it again.
      write('Я ещё и опаздываю');
      await pass();
      expect(my.conversations.ask).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        { isSaid: true },
      );
    });

    it('still books one whose question waits', async () => {
      my.conversations.waitingAnswer.mockResolvedValue({ kind: 'PASSED_ON' });
      write('Запишите меня на субботу');
      await pass();
      expect(said('answer')).toContain('Что сделать?');
    });
  });

  describe('when the business has no AI left', () => {
    const refuse = (fresh: string[], refusal = DialogRefusal.BUTTONS) =>
      my.gate.refuse(refusal, {
        step: step(),
        answerAt: at,
        place: place(),
        talk: { fresh },
      } as unknown as DialogQuestion);

    it('follows the same rules as with the AI switched off', async () => {
      await refuse(['Не смогу прийти']);
      expect(my.own.list).toHaveBeenCalledOnce();

      my.conversations.waitingAnswer.mockResolvedValue({ kind: 'PASSED_ON' });
      my.messages.lastKind.mockResolvedValue('PASSED_ON');
      await refuse(['и ещё вопрос']);
      expect(my.intake.answer).not.toHaveBeenCalled();
      expect(my.intake.drop).toHaveBeenCalled();
    });

    it('does not ask for the location first', async () => {
      my.places.open.mockResolvedValue([place(), place({ id: 'two' })]);
      my.registry.acceptsDialogs.mockResolvedValue(false);
      my.talks.read.mockResolvedValue({
        before: [],
        fresh: ['Ноготь отвалился'],
        until: at,
      });
      await pass({ locationId: null });
      expect(my.intake.askFirst).not.toHaveBeenCalled();
      expect(my.conversations.ask).toHaveBeenCalledOnce();
    });
  });

  it('gives the phone to a banned person', async () => {
    my.guests.of.mockResolvedValue({ isBanned: true });
    expect(await pass()).toBeNull();
    expect(said('answer')).toContain('200-00-00');
  });

  it('gives health, money and complaints to a person, also without the AI', async () => {
    my.settings.of.mockResolvedValue({ aiEnabled: false });
    my.talks.read.mockResolvedValue({
      before: [],
      fresh: ['Верните деньги'],
      until: at,
    });
    expect(await pass()).toBeNull();
    expect(my.conversations.ask).toHaveBeenCalledOnce();
    // The question ends after it is passed on: a crash between them repeats it, not loses.
    expect(my.conversations.ask.mock.invocationCallOrder[0]).toBeLessThan(
      my.intake.drop.mock.invocationCallOrder[0],
    );
  });

  it('gives a complaint to a person when no location takes visits', async () => {
    my.places.open.mockResolvedValue([]);
    my.talks.read.mockResolvedValue({
      before: [],
      fresh: ['Верните деньги'],
      until: at,
    });
    expect(await pass()).toBeNull();
    expect(my.conversations.ask).toHaveBeenCalledOnce();
    expect(my.intake.answer).not.toHaveBeenCalled();
  });

  it('greets', async () => {
    my.talks.read.mockResolvedValue({
      before: [],
      fresh: ['Привет!'],
      until: at,
    });
    expect(await pass()).toBeNull();
    expect(my.guide.invite).toHaveBeenCalledOnce();

    // A second job of the same moment.
    my.intake.drop.mockResolvedValue(false);
    await pass();
    expect(my.guide.invite).toHaveBeenCalledOnce();
  });

  it('asks about the location first', async () => {
    my.places.open.mockResolvedValue([place(), place({ id: 'two' })]);
    expect(await pass()).toBeNull();
    expect(said('askFirst')).toContain('филиал');
  });

  it.each([
    [DialogRefusal.BUTTONS, 'answer', 'Что сделать?'],
    [DialogRefusal.PHONE, 'askFirst', 'Поделитесь номером'],
  ] as const)('words the refusal %s', async (refusal, by, words) => {
    const question = {
      step: step(),
      answerAt: at,
      place: place(),
      talk: { fresh: ['маникюр'] },
    };
    await my.gate.refuse(refusal, question as DialogQuestion);
    expect(said(by)).toContain(words);
  });
});
