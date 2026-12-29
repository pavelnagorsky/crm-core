import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { ClientAiRefusal } from '../../ai-allowance/enums/client-ai-refusal.enum.js';
import { ClientAiAllowanceService } from '../../ai-allowance/services/client-ai-allowance.service.js';
import { ClientBotQuestions } from '../../client-bot/services/client-bot-questions.service.js';
import { DialogRefusal } from '../enums/dialog-refusal.enum.js';
import { NOW } from '../testing/fixtures.js';
import { DialogSessions } from './dialog-sessions.service.js';

const CHAT = { id: 'chat', botId: 'bot', brandId: 'brand' };
const PERSON = { isGuest: false, guestCapOff: false, isTest: false };
const at = new Date(NOW.getTime() - 1000);

const db = {
  $queryRaw: vi.fn(),
  $executeRaw: vi.fn(),
  $transaction: (work: (tx: unknown) => unknown) => work(db),
  clientBotDialog: {
    findFirst: vi.fn(),
    create: vi.fn(),
    count: vi.fn(),
    updateManyAndReturn: vi.fn(),
  },
  clientBotRequest: { create: vi.fn(), count: vi.fn() },
};
const questions = { isCurrent: vi.fn(), hold: vi.fn() };
const allowance = {
  takeDialog: vi.fn(),
  dialogStop: vi.fn(),
  testStop: vi.fn(),
  returnDialog: vi.fn(),
};
const dialogs = new DialogSessions(
  testDb(db),
  allowance as unknown as ClientAiAllowanceService,
  questions as unknown as ClientBotQuestions,
);
const open = (person = PERSON) => dialogs.open(CHAT, at, person, NOW);

describe('DialogSessions', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    questions.isCurrent.mockResolvedValue(true);
    db.clientBotRequest.count.mockResolvedValue(1);
    db.clientBotDialog.findFirst.mockResolvedValue(null);
    db.clientBotDialog.create.mockResolvedValue({ id: 'new' });
    db.clientBotDialog.count.mockResolvedValue(0);
    db.clientBotRequest.create.mockResolvedValue({ id: 'request' });
    allowance.takeDialog.mockResolvedValue({
      period: '2026-12',
      refusal: null,
    });
    allowance.dialogStop.mockResolvedValue(null);
    allowance.testStop.mockResolvedValue(null);
  });

  it('counts a new dialogue once and takes the question', async () => {
    expect(await open()).toMatchObject({ dialog: { id: 'new' } });
    expect(questions.hold).toHaveBeenCalledWith('chat');
    expect(allowance.takeDialog).toHaveBeenCalledTimes(1);
  });

  it('goes on with the live one for free', async () => {
    db.clientBotDialog.findFirst.mockResolvedValue({
      id: 'live',
      answers: 19,
      offTopic: 0,
    });
    expect(await open()).toMatchObject({ dialog: { id: 'live' } });
    expect(allowance.takeDialog).not.toHaveBeenCalled();
  });

  it('counts nothing for a question that has moved on', async () => {
    questions.isCurrent.mockResolvedValue(false);
    expect(await open()).toBeNull();
    expect(allowance.takeDialog).not.toHaveBeenCalled();
  });

  it.each([
    { answers: 20, offTopic: 0, runs: 20 },
    { answers: 5, offTopic: 3, runs: 5 },
    { answers: 0, offTopic: 0, runs: 40 },
  ])('leaves the buttons after %j', async ({ runs, ...used }) => {
    db.clientBotRequest.count.mockResolvedValue(runs);
    db.clientBotDialog.findFirst.mockResolvedValue({ id: 'live', ...used });
    expect(await open()).toEqual({ refusal: DialogRefusal.BUTTONS });
    expect(db.clientBotRequest.create).not.toHaveBeenCalled();
  });

  it('keeps the question for the one asked for a phone', async () => {
    allowance.takeDialog.mockResolvedValue({
      period: null,
      refusal: ClientAiRefusal.GUEST_LIMIT,
    });
    expect(await open({ ...PERSON, isGuest: true })).toEqual({
      refusal: DialogRefusal.PHONE,
    });
    expect(questions.hold).not.toHaveBeenCalled();
  });

  it('does not count the tests of the salon, but limits them', async () => {
    await open({ ...PERSON, isTest: true });
    expect(allowance.takeDialog).not.toHaveBeenCalled();
    db.clientBotDialog.count.mockResolvedValue(30);
    expect(await open({ ...PERSON, isTest: true })).toEqual({
      refusal: DialogRefusal.BUTTONS,
    });
  });

  it('stops the tests of the salon when the AI is switched off', async () => {
    allowance.testStop.mockResolvedValue(ClientAiRefusal.OFF);
    expect(await open({ ...PERSON, isTest: true })).toEqual({
      refusal: DialogRefusal.BUTTONS,
    });
    expect(db.clientBotDialog.create).not.toHaveBeenCalled();
  });

  describe('of a muted person', () => {
    const live = { id: 'live', bookedAt: null };
    const mute = () => dialogs.giveBackMuted('brand', 'chat', at, NOW);
    beforeEach(() => {
      db.clientBotDialog.updateManyAndReturn.mockResolvedValue([]);
    });

    it('is returned', async () => {
      db.clientBotDialog.findFirst.mockResolvedValue(live);
      await mute();
      expect(db.clientBotDialog.findFirst.mock.lastCall![0]).toMatchObject({
        where: { startedAt: { lte: at } },
      });
      expect(db.clientBotDialog.updateManyAndReturn).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'live', returnedAt: null },
          data: { returnedAt: NOW, isMutedBack: true },
        }),
      );
    });

    it.each([
      ['gave a booking', { ...live, bookedAt: NOW }, [0, 0]],
      ['is the second of the person', live, [1, 1]],
      ['is the eleventh of the month', live, [0, 10]],
      ['does not exist', null, [0, 0]],
    ])('stays counted when it %s', async (_, last, [ofChat, ofMonth]) => {
      db.clientBotDialog.findFirst.mockResolvedValue(last);
      db.clientBotDialog.count
        .mockResolvedValueOnce(ofChat)
        .mockResolvedValueOnce(ofMonth);
      await mute();
      expect(db.clientBotDialog.updateManyAndReturn).not.toHaveBeenCalled();
    });
  });

  it('returns a dialogue without a single answer', async () => {
    db.clientBotDialog.updateManyAndReturn.mockResolvedValue([
      {
        period: '2026-12',
        isGuest: false,
        startedAt: NOW,
        chat: { bot: { brandId: 'brand' } },
      },
    ]);
    await inTransaction(db, () => dialogs.giveBackEmpty('new', NOW));
    expect(allowance.returnDialog).toHaveBeenCalledTimes(1);
    db.clientBotDialog.updateManyAndReturn.mockResolvedValue([]);
    await inTransaction(db, () => dialogs.giveBackEmpty('new', NOW));
    expect(allowance.returnDialog).toHaveBeenCalledTimes(1);
  });
});
