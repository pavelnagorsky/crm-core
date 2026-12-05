import { StaffEarningType } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of staff earnings that a person made. Subject: `STAFF`, the master. */

/** A manual earning entered by staff. */
export const StaffEarningAdded = defineDomainEvent<{
  earningId: string;
  staffId: string;
  type: StaffEarningType;
}>('staff-earning.added');

