import { StaffEarningType } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of staff earnings that a person made. Subject: `STAFF`, the master. */

/** A manual earning or a product sale commission entered by staff. */
export const StaffEarningAdded = defineDomainEvent<{
  earningId: string;
  staffId: string;
  type: StaffEarningType;
}>('staff-earning.added');

/** A booking commission reversed because the visit changed, by a person. */
export const StaffEarningReversed = defineDomainEvent<{
  earningId: string;
  reversesEarningId: string;
  staffId: string;
  bookingId: string;
}>('staff-earning.reversed');
