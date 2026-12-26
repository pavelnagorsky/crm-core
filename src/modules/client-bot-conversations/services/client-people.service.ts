import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { withTransactionRetry } from '../../../shared/database/transactions/transaction-retry.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { ClientBotAuditPayload } from '../../client-bot/interfaces/client-bot-audit-payload.interface.js';
import { ClientBotChatWithBot } from '../../client-bot/interfaces/client-bot-chat-with-bot.type.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import { ClientBotPhones } from '../../client-bot/services/client-bot-phones.service.js';
import { ClientBotQuestions } from '../../client-bot/services/client-bot-questions.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import {
  ClientPersonLinked,
  ClientPersonMuted,
  ClientPersonUnlinked,
  ClientPersonUnmuted,
} from '../events/client-conversation.events.js';
import { closed } from '../rules/conversation-rules.js';
import { personName } from '../rules/person-name.js';
import { ConversationStore } from './conversation-store.service.js';

/** What staff decides about a person of a chat, all of it in the journal. */
@Injectable()
export class ClientPeople {
  constructor(
    private readonly db: DatabaseService,
    private readonly store: ConversationStore,
    private readonly phones: ClientBotPhones,
    private readonly chats: ClientBotChats,
    private readonly clients: ClientsService,
    private readonly publisher: DomainEventPublisher,
    private readonly questions: ClientBotQuestions,
  ) {}

  /** «Не отвечать этому человеку»: the open question goes away too. */
  async mute(
    chat: ClientBotChatWithBot,
    isMuted: boolean,
    actor: AuditActor,
    now = new Date(),
  ): Promise<void> {
    const write = async (tx: Prisma.TransactionClient) => {
      const isChanged = await this.chats.setMuted(
        chat.id,
        isMuted ? now : null,
        tx,
      );
      if (!isChanged) return;
      if (isMuted) await this.questions.drop(chat.id, tx);
      await this.publisher.publish(
        tx,
        isMuted ? ClientPersonMuted : ClientPersonUnmuted,
        {
          ...this.inJournal(
            chat,
            isMuted
              ? AuditEvent.CLIENT_BOT_PERSON_MUTED
              : AuditEvent.CLIENT_BOT_PERSON_UNMUTED,
            personName(chat.name),
            actor,
          ),
          data: { chatId: chat.id },
        },
      );
    };
    await withTransactionRetry('client-person.mute', () =>
      this.db.$transaction(write),
    );
    if (!isMuted) return;
    const open = await this.store.findOpen(chat.id);
    if (open) await this.store.change(open.id, () => closed(now));
  }

  /** «Привязать к клиенту»: the chat gets the bookings and the discount of this card. Null unties. */
  async link(
    chat: ClientBotChatWithBot,
    clientId: string | null,
    actor: AuditActor,
  ): Promise<void> {
    const guest = await this.phones.guestOf(chat.id);
    if (!guest)
      throw new AppException(
        ErrorCode.CLIENT_DIALOG_NO_PHONE,
        HttpStatus.CONFLICT,
      );
    if (guest.clientId === clientId) return;
    const { brandId } = chat.bot;
    // An untied card may be gone by now.
    const client = clientId
      ? await this.clients.findInBrand(brandId, clientId)
      : (await this.clients.contactsInBrand(brandId, [guest.clientId!])).get(
          guest.clientId!,
        );
    const names = [
      personName(chat.name),
      [client?.firstName, client?.lastName].filter(Boolean).join(' '),
    ];
    const write = async (tx: Prisma.TransactionClient) => {
      if (!(await this.phones.linkClient(chat.id, clientId, actor.id!, tx)))
        throw new AppException(
          ErrorCode.CLIENT_DIALOG_NO_PHONE,
          HttpStatus.CONFLICT,
        );
      await this.publisher.publish(
        tx,
        clientId ? ClientPersonLinked : ClientPersonUnlinked,
        {
          ...this.inJournal(
            chat,
            clientId
              ? AuditEvent.CLIENT_BOT_CLIENT_LINKED
              : AuditEvent.CLIENT_BOT_CLIENT_UNLINKED,
            names.filter(Boolean).join(' - '),
            actor,
          ),
          data: { chatId: chat.id, clientId: clientId ?? guest.clientId! },
        },
      );
    };
    await withTransactionRetry('client-person.link', () =>
      this.db.$transaction(write),
    );
  }

  private inJournal(
    { bot: { id, brandId, username } }: ClientBotChatWithBot,
    eventType: AuditEvent,
    name: string,
    actor: AuditActor,
  ) {
    const payload: ClientBotAuditPayload = { username, name };
    return {
      brandId,
      actor,
      subject: { type: AuditEntity.CLIENT_BOT, id },
      audit: {
        entityType: AuditEntity.CLIENT_BOT,
        entityId: id,
        eventType,
        actionType: AuditActionType.ACTION,
        payload: { ...payload },
      },
    };
  }
}
