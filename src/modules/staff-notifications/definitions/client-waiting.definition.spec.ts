import { StaffNotificationViewer } from '../interfaces/staff-notification-viewer.interface.js';
import { clientWaiting } from './client-waiting.definition.js';

async function seenBy(userId: string, leaderId: string | null) {
  const composed = await clientWaiting.compose(
    {
      type: 'client-bot.question-asked',
      locationId: 'loc',
      data: {
        conversationId: 'conversation',
        chatId: 'chat',
        clientName: ' Анна ',
        text: 'Можно с собакой?',
        isReminder: false,
        leaderId,
      },
    } as never,
    {} as never,
  );
  return composed!.content({ userId, whole: true } as StaffNotificationViewer);
}

describe('clientWaiting', () => {
  it('a question is for everyone who leads the bookings', async () => {
    expect(await seenBy('anna', null)).toMatchObject({
      data: { clientName: 'Анна', messageText: 'Можно с собакой?' },
      link: { locationId: 'loc', chatId: 'chat' },
    });
  });

  it('more words in a talk somebody leads are for this person alone', async () => {
    expect(await seenBy('maria', 'maria')).not.toBeNull();
    expect(await seenBy('anna', 'maria')).toBeNull();
  });
});
