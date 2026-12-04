import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/**
 * A person accepted an invitation to the team. `locationId` set: access to that location;
 * null: brand-wide access (the event has `brandId`). Actor: the person who accepted.
 */
export const InvitationAccepted = defineDomainEvent<{
  invitationId: string;
  userId: string;
  /** Who sent the invitation, if known. */
  invitedByUserId: string | null;
  name: string;
  /** The role or access preset as people see it, e.g. «Администратор». */
  roleTitle: string | null;
}>('access.invitation-accepted');
