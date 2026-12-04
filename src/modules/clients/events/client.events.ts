import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of a client of a brand. Subject: `CLIENT`. */

/** A new client, added by staff, by the booking flow or by a file import. */
export const ClientCreated = defineDomainEvent<{ clientId: string }>(
  'client.created',
);

/** Profile fields changed by staff. */
export const ClientUpdated = defineDomainEvent<{ clientId: string }>(
  'client.updated',
);

/** The client was banned or the ban was lifted or changed. */
export const ClientBanChanged = defineDomainEvent<{
  clientId: string;
  banned: boolean;
}>('client.ban-changed');

/** The email typed for a booking was saved to a profile that had none. */
export const ClientEmailFilled = defineDomainEvent<{ clientId: string }>(
  'client.email-filled',
);
