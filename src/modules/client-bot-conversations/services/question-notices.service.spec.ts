import { inTransaction } from '../../../shared/database/transactions/testing/test-database.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { ClientQuestionAsked } from '../events/client-conversation.events.js';
import { after, chat, conversation, led, NOON } from '../testing/fixtures.js';
import { QuestionNotices } from './question-notices.service.js';

function setup(linkId: string | null = null) {
  const publisher = { publish: vi.fn(async () => undefined) };
  const cards = { create: vi.fn(async () => undefined) };
  const tx = {};
  const notices = new QuestionNotices(
    publisher as never,
    cards as never,
    { linkOf: async () => linkId } as never,
    { lastText: async () => 'Можно с собакой?' } as never,
  );
  return { publisher, cards, tx: tx as never, notices };
}

describe('QuestionNotices', () => {
  it('the team hears of a new question', async () => {
    const { notices, publisher, tx } = setup();
    await inTransaction(tx, () =>
      notices.tellTeam(conversation(), chat(), false),
    );
    expect(publisher.publish).toHaveBeenCalledExactlyOnceWith(
      ClientQuestionAsked,
      expect.objectContaining({
        locationId: 'loc',
        data: {
          conversationId: 'conversation',
          chatId: 'chat',
          clientName: 'Анна',
          text: 'Можно с собакой?',
          isReminder: false,
          leaderId: null,
        },
      }),
    );
  });

  it('a leader who answers from Telegram gets a card with a sound', async () => {
    const { notices, publisher, cards, tx } = setup('link');
    await inTransaction(tx, () =>
      notices.tellLeader(
        led({ version: 3, waitingSince: after(5) }),
        chat(),
        NOON,
      ),
    );
    expect(cards.create).toHaveBeenCalledWith([
      expect.objectContaining({
        linkId: 'link',
        kind: TelegramCardKind.CLIENT_QUESTION,
        dedupeKey: 'link:question:conversation:3',
        silent: false,
      }),
    ]);
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('a leader who answers from the cabinet gets a notification of their own', async () => {
    const { notices, publisher, cards, tx } = setup();
    await inTransaction(tx, () =>
      notices.tellLeader(led({ waitingSince: NOON }), chat(), NOON),
    );
    expect(cards.create).not.toHaveBeenCalled();
    expect(publisher.publish).toHaveBeenCalledWith(
      ClientQuestionAsked,
      expect.objectContaining({
        data: expect.objectContaining({ leaderId: 'maria', isReminder: false }),
      }),
    );
  });
});
