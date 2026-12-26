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
    conversations: { isLed: vi.fn().mockResolvedValue(false), ask: vi.fn() },
    talks: {
      read: vi
        .fn()
        .mockResolvedValue({ before: [], fresh: ['маникюр'], until: at }),
    },
    intake: {
      drop: vi.fn().mockResolvedValue(true),
      answer: vi.fn(),
      askFirst: vi.fn(),
    },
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
    expect(said('answer')).toContain('Чтобы записаться');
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
    [DialogRefusal.BUTTONS, 'answer', 'Чтобы записаться'],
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
