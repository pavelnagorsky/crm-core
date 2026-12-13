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

/**
 * The client got a referrer whose reward is PENDING (docs/loyalty-stage2-api.md, section 7): staff
 * set it, or the acquisition projection took it from the first booking. Bonuses sync the client's
 * first completed visit, so the reward comes whichever of this and the visit event is first.
 */
export const ClientReferralPending = defineDomainEvent<{ clientId: string }>(
  'client.referral-pending',
);

/** The email typed for a booking was saved to a profile that had none. */
export const ClientEmailFilled = defineDomainEvent<{ clientId: string }>(
  'client.email-filled',
);
