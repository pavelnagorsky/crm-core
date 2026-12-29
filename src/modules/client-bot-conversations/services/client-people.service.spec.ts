import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import {
  ClientPersonLinked,
  ClientPersonMuted,
  ClientPersonUnlinked,
} from '../events/client-conversation.events.js';
import { conversationTable } from '../testing/conversation-table.js';
import { chat, conversation, NOON } from '../testing/fixtures.js';
import { ClientPeople } from './client-people.service.js';

const maria = {
  id: 'maria',
  name: 'Мария',
  role: AuditActorRole.STAFF,
};
const anna = { id: 'anna', firstName: 'Анна', lastName: 'Ковалёва' };

function setup({
  isChanged = true,
  guest = { phone: '+375291234567', clientId: null as string | null } as {
    phone: string;
    clientId: string | null;
  } | null,
  isLinked = true,
} = {}) {
  const table = conversationTable([conversation()]);
  const questions = { drop: vi.fn(async () => undefined) };
  const phones = {
    guestOf: async () => guest,
    linkClient: vi.fn(async () => isLinked),
  };
  const publisher = { publish: vi.fn(async () => undefined) };
  const service = new ClientPeople(
    testDb(table.db),
    table.store,
    phones as never,
    { setMuted: async () => isChanged } as never,
    {
      findInBrand: async () => anna,
      contactsInBrand: async () => new Map([['anna', anna]]),
    } as never,
    publisher as never,
    questions as never,
  );
  return { ...table, questions, phones, publisher, service };
}

describe('ClientPeople', () => {
  it('muting closes the question, leaves nothing to the bot and is in the journal', async () => {
    const { service, rows, questions, publisher } = setup();
    await service.mute(chat(), true, maria, NOON);
    expect(rows[0].status).toBe('CLOSED');
    expect(questions.drop).toHaveBeenCalledWith('chat');
    expect(publisher.publish).toHaveBeenCalledExactlyOnceWith(
      ClientPersonMuted,
      expect.objectContaining({
        actor: maria,
        audit: expect.objectContaining({
          eventType: AuditEvent.CLIENT_BOT_PERSON_MUTED,
        }),
      }),
    );
  });

  it('a repeated press is not in the journal twice', async () => {
    const { service, publisher } = setup({ isChanged: false });
    await service.mute(chat(), true, maria, NOON);
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('answering again opens nothing', async () => {
    const { service, rows, questions } = setup();
    await service.mute(chat(), false, maria, NOON);
    expect(rows[0].status).toBe('WAITING');
    expect(questions.drop).not.toHaveBeenCalled();
  });

  it('ties a client and unties it, both in the journal', async () => {
    const tie = setup();
    await tie.service.link(chat(), 'anna', maria);
    expect(tie.phones.linkClient).toHaveBeenCalledWith('chat', 'anna', 'maria');
    expect(tie.publisher.publish).toHaveBeenCalledWith(
      ClientPersonLinked,
      expect.objectContaining({ data: { chatId: 'chat', clientId: 'anna' } }),
    );
    const untie = setup({
      guest: { phone: '+375291234567', clientId: 'anna' },
    });
    await untie.service.link(chat(), null, maria);
    expect(untie.publisher.publish).toHaveBeenCalledWith(
      ClientPersonUnlinked,
      expect.objectContaining({ data: { chatId: 'chat', clientId: 'anna' } }),
    );
  });

  it('nobody is tied without a confirmed phone, also when it is gone meanwhile', async () => {
    for (const options of [{ guest: null }, { isLinked: false }]) {
      const { service, publisher } = setup(options);
      await expect(service.link(chat(), 'anna', maria)).rejects.toMatchObject({
        errorCode: ErrorCode.CLIENT_DIALOG_NO_PHONE.code,
      });
      expect(publisher.publish).not.toHaveBeenCalled();
    }
  });
});
