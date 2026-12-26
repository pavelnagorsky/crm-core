import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** A client of a bot waits for a person of the salon, or still waits after 15 working minutes. Subject: none. */
export const ClientQuestionAsked = defineDomainEvent<{
  conversationId: string;
  chatId: string;
  /** As in Telegram, may be empty. */
  clientName: string;
  /** The start of the last text; null: a photo. */
  text: string | null;
  isReminder: boolean;
  /** Only this person hears it: they lead the talk. Null: the whole team. */
  leaderId: string | null;
}>('client-bot.question-asked');

/** What staff did with a person of a chat. Subject: the bot. */
export const ClientPersonMuted = defineDomainEvent<{ chatId: string }>(
  'client-bot.person-muted',
);

export const ClientPersonUnmuted = defineDomainEvent<{ chatId: string }>(
  'client-bot.person-unmuted',
);

export const ClientPersonLinked = defineDomainEvent<{
  chatId: string;
  clientId: string;
}>('client-bot.person-linked');

export const ClientPersonUnlinked = defineDomainEvent<{
  chatId: string;
  clientId: string;
}>('client-bot.person-unlinked');
