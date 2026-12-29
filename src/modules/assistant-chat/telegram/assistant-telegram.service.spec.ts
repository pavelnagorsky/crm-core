import { inTransaction } from '../../../shared/database/transactions/testing/test-database.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { DRAFT_REPEAT_MS } from '../constants/assistant-chat.constants.js';
import { AssistantTelegramService } from './assistant-telegram.service.js';

function setup(card: object | null = null) {
  const cards = {
    showDraft: vi.fn().mockResolvedValue(undefined),
    create: vi.fn(),
    liveLinks: vi.fn().mockResolvedValue(new Map([['u', { linkId: 'l' }]])),
    findOwn: vi.fn().mockResolvedValue(card),
  };
  return {
    cards,
    service: new AssistantTelegramService(
      cards as unknown as TelegramCardsService,
      {
        findByUser: async () => ({
          screenOpenedAt: new Date('2026-12-24T10:00:00Z'),
        }),
      } as never,
    ),
  };
}

it.each([
  ['2026-12-24T09:59:00Z', true],
  ['2026-12-24T10:01:00Z', false],
])('a screen opened since %s: %s', async (at, opened) => {
  await expect(setup().service.openedSince('u', new Date(at))).resolves.toBe(
    opened,
  );
});

describe('showProgress', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const request = { userId: 'u', draftId: 7 };

  it('shows new words at once and keeps the message alive', async () => {
    const { service, cards } = setup();
    const progress = service.showProgress(request);
    await vi.advanceTimersByTimeAsync(0);
    progress.show('Смотрю записи...');
    progress.show('Смотрю записи...');
    await vi.advanceTimersByTimeAsync(DRAFT_REPEAT_MS);
    expect(cards.showDraft.mock.calls).toEqual([
      ['u', 7, 'Думаю...'],
      ['u', 7, 'Смотрю записи...'],
      ['u', 7, 'Смотрю записи...'],
    ]);
    await progress.end();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('never lets an older text come over a newer one', async () => {
    const { service, cards } = setup();
    let arrive = () => {};
    cards.showDraft.mockReturnValueOnce(
      new Promise<void>((resolve) => (arrive = resolve)),
    );
    const progress = service.showProgress(request);
    progress.show('Смотрю записи...');
    await vi.advanceTimersByTimeAsync(0);
    expect(cards.showDraft).toHaveBeenCalledTimes(1);
    arrive();
    await vi.advanceTimersByTimeAsync(0);
    expect(cards.showDraft).toHaveBeenLastCalledWith(
      'u',
      7,
      'Смотрю записи...',
    );
    await progress.end();
  });

  it('a slow Telegram holds the answer for one message only', async () => {
    const { service, cards } = setup();
    let arrive = () => {};
    cards.showDraft.mockReturnValueOnce(
      new Promise<void>((resolve) => (arrive = resolve)),
    );
    const progress = service.showProgress(request);
    await vi.advanceTimersByTimeAsync(0);
    progress.show('Смотрю записи...');
    progress.show('Думаю...');
    progress.show('Ищу время...');
    const end = progress.end();
    arrive();
    await end;
    expect(cards.showDraft).toHaveBeenCalledTimes(1);
  });

  it('ends only when the last message has arrived, and forgives a lost one', async () => {
    const { service, cards } = setup();
    let arrive = () => {};
    cards.showDraft.mockReturnValueOnce(
      new Promise<void>((resolve) => (arrive = resolve)),
    );
    let ended = false;
    const progress = service.showProgress(request);
    await vi.advanceTimersByTimeAsync(0);
    const end = progress.end().then(() => (ended = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toBe(false);
    arrive();
    await end;

    cards.showDraft.mockRejectedValueOnce(new Error('telegram'));
    const lost = service.showProgress(request);
    await vi.advanceTimersByTimeAsync(0);
    await expect(lost.end()).resolves.toBeUndefined();
  });
});

describe('reviewOf', () => {
  const card = {
    brandId: 'b',
    locationId: 'l',
    payload: { reviewId: 'rev' },
  };

  it('reads the review of an own card', async () => {
    const { service, cards } = setup(card);
    expect(await service.reviewOf('c', 'u')).toEqual({
      brandId: 'b',
      locationId: 'l',
      reviewId: 'rev',
    });
    expect(cards.findOwn).toHaveBeenCalledWith('c', 'u');
  });

  it.each([null, { ...card, payload: {} }, { ...card, locationId: null }])(
    'knows no review in %j',
    async (other) => {
      expect(await setup(other).service.reviewOf('c', 'u')).toBeNull();
    },
  );
});

it('sends the end of a request once', async () => {
  const { service, cards } = setup();
  const recipient = await service.recipient('u');
  await inTransaction({}, () =>
    service.sendEnd({ id: 'r', brandId: 'b' }, recipient!),
  );
  expect(cards.create.mock.calls[0][0]).toMatchObject([
    { linkId: 'l', dedupeKey: 'assistant:r', sourceId: 'r' },
  ]);
});
