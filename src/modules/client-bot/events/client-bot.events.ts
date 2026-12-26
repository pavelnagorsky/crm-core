import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of the bot of a brand. Subject: the bot. */

export const ClientBotCreated = defineDomainEvent<{ botId: string }>(
  'client-bot.created',
);

export const ClientBotActivated = defineDomainEvent<{ botId: string }>(
  'client-bot.activated',
);

export const ClientBotPaused = defineDomainEvent<{ botId: string }>(
  'client-bot.paused',
);

export const ClientBotTokenRotated = defineDomainEvent<{ botId: string }>(
  'client-bot.token-rotated',
);

export const ClientBotSettingsUpdated = defineDomainEvent<{ brandId: string }>(
  'client-bot.settings-updated',
);

/** Another bot works instead of it, or none: nobody can answer in it any more. */
export const ClientBotRetired = defineDomainEvent<{ botId: string }>(
  'client-bot.retired',
);

/** Telegram does not take the token of a bot, or its creator has left the business: the owner has to act. */
export const ClientBotTroubled = defineDomainEvent<{
  botId: string;
  trouble: 'BROKEN' | 'OWNER_LOST';
}>('client-bot.troubled');

/** News for a client or an answer of a person was not delivered by the bot. Subject: the message. */
export const ClientBotMessageFailed = defineDomainEvent<{
  messageId: string;
  kind: string;
  bookingId: string | null;
}>('client-bot.message-failed');
