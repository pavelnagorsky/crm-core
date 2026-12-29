import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { WaitingQuestions } from './waiting-questions.service.js';

const NOW = new Date('2026-12-24T12:00:00Z');

function setup() {
  const db = {
    $transaction: vi.fn((run: (tx: unknown) => unknown): unknown => run(db)),
    clientBotConversation: {
      groupBy: vi.fn(async (_query: { where: object }) => [
        { locationId: 'loc', _count: { _all: 2 } },
        { locationId: 'busy', _count: { _all: 80 } },
      ]),
      findMany: vi.fn(async (_query: { where: object }) => [
        { id: 'c1' },
        { id: 'c2' },
      ]),
    },
  };
  const cards = { create: vi.fn(async (drafts: object[]) => drafts.length) };
  return {
    questions: new WaitingQuestions(db as never, cards as never),
    db,
    cards,
  };
}

describe('WaitingQuestions', () => {
  it('counts what it would send, without what another person leads', async () => {
    const { questions, db } = setup();
    await expect(questions.count(['loc', 'busy'], 'olga')).resolves.toEqual(
      new Map([
        ['loc', 2],
        ['busy', 50],
      ]),
    );
    await questions.send(
      { brandId: 'brand', locationId: 'loc' },
      { userId: 'olga', linkId: 'link' },
      NOW,
    );
    const { groupBy, findMany } = db.clientBotConversation;
    const where = {
      OR: [{ status: 'WAITING' }, { status: 'HUMAN', staffUserId: 'olga' }],
    };
    expect(groupBy.mock.calls[0][0]).toMatchObject({
      where: { ...where, locationId: { in: ['loc', 'busy'] } },
    });
    expect(findMany.mock.calls[0][0]).toMatchObject({
      where: { ...where, locationId: { in: ['loc'] } },
      orderBy: { waitingSince: 'asc' },
    });
  });

  it('sends a card for each, every time it is asked for', async () => {
    const { questions, cards } = setup();
    await expect(
      questions.send(
        { brandId: 'brand', locationId: 'loc' },
        { userId: 'olga', linkId: 'link' },
        NOW,
      ),
    ).resolves.toBe(2);
    expect(cards.create.mock.calls[0][0]).toMatchObject([
      {
        kind: TelegramCardKind.CLIENT_QUESTION,
        sourceId: 'c1',
        dedupeKey: null,
      },
      {
        kind: TelegramCardKind.CLIENT_QUESTION,
        sourceId: 'c2',
        linkId: 'link',
      },
    ]);
  });
});
