import { LateAnswerSubscriber } from './late-answer.subscriber.js';

describe('LateAnswerSubscriber', () => {
  const messages = {
    draftOf: vi.fn((chatId: string, answer: object) =>
      Promise.resolve({ chatId, ...answer }),
    ),
    send: vi.fn(),
  };
  const subscriber = new LateAnswerSubscriber(messages as never);
  const answered = (chatId: string | null) =>
    subscriber.onAnswered({
      id: 'event',
      occurredAt: '2026-12-30T09:00:00.000Z',
      data: { bookingId: 'b1', chatId, minutes: 20 },
    } as never);

  beforeEach(() => vi.clearAllMocks());

  it('tells the client once, while it is still news', async () => {
    await answered('chat');
    expect(messages.send).toHaveBeenCalledWith(
      expect.objectContaining({
        chatId: 'chat',
        dedupeKey: 'late:event',
        expiresAt: new Date('2026-12-30T10:00:00Z'),
      }),
    );
    expect(JSON.stringify(messages.send.mock.calls)).toContain(
      'Салон ждёт вас',
    );
  });

  it('has nobody to tell when the chat is gone', async () => {
    await answered(null);
    expect(messages.send).not.toHaveBeenCalled();
  });
});
