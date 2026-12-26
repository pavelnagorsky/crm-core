import { after, conversation, led, NOON } from '../testing/fixtures.js';
import { conversationTable } from '../testing/conversation-table.js';
import { afterStaffReply, closed } from '../rules/conversation-rules.js';

const nothing = () => Promise.resolve();

describe('ConversationStore', () => {
  it('opens one conversation per person and sets its first timer', async () => {
    const { store, rows, timers } = conversationTable();
    const question = {
      chatId: 'chat',
      locationId: 'loc',
      waitingSince: NOON,
      now: NOON,
    };
    const [first, second] = [
      await store.open(question, nothing),
      await store.open(question, nothing),
    ];
    expect(first).toMatchObject({ status: 'WAITING' });
    expect(second).toBeNull();
    expect(rows).toHaveLength(1);
    expect(timers.send).toHaveBeenCalledExactlyOnceWith(
      { conversationId: 'conversation-1', version: 0 },
      after(15),
      expect.anything(),
    );
  });

  it('refuses the 21st question of people without a phone', async () => {
    const { store, rows, asked } = conversationTable();
    const guest = {
      chatId: 'chat',
      locationId: 'loc',
      waitingSince: NOON,
      guestOf: 'brand',
      now: NOON,
    };
    asked.ofGuests = 20;
    expect(await store.open(guest, nothing)).toBe('LIMIT');
    expect(rows).toHaveLength(0);
    asked.ofGuests = 19;
    expect(await store.open(guest, nothing)).toMatchObject({ chatId: 'chat' });
    expect(
      await store.open(
        { ...guest, chatId: 'other', guestOf: undefined },
        nothing,
      ),
    ).toMatchObject({ chatId: 'other' });
  });

  it('counts the version, sets the next timer and redraws the cards', async () => {
    const { store, timers, cards } = conversationTable([conversation()]);
    const changed = await store.change('conversation', () =>
      afterStaffReply('maria', NOON),
    );
    expect(changed).toMatchObject({ version: 1, status: 'HUMAN' });
    expect(timers.send).toHaveBeenCalledWith(
      { conversationId: 'conversation', version: 1 },
      after(120),
      expect.anything(),
    );
    expect(cards.refreshSource).toHaveBeenCalledOnce();
  });

  it('decides again when somebody was faster', async () => {
    const { store, rows } = conversationTable([conversation()]);
    const seen: number[] = [];
    await store.change('conversation', ({ version }) => {
      seen.push(version);
      if (seen.length === 1) rows[0].version = 1;
      return afterStaffReply('maria', NOON);
    });
    expect(seen).toEqual([0, 1]);
    expect(rows[0].version).toBe(2);
  });

  it('a closed conversation does not change', async () => {
    const { store } = conversationTable([
      led({ status: 'CLOSED', closedAt: NOON }),
    ]);
    expect(await store.change('conversation', () => closed(NOON))).toBeNull();
  });
});
