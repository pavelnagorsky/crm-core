import { StaffStatus } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of a staff member. Subject: `STAFF`. */

export const StaffCreated = defineDomainEvent<{ staffId: string }>(
  'staff.created',
);

/** Card, services or price level changed. */
export const StaffUpdated = defineDomainEvent<{ staffId: string }>(
  'staff.updated',
);

/** Moved to active or inactive. */
export const StaffStatusChanged = defineDomainEvent<{
  staffId: string;
  status: StaffStatus;
}>('staff.status-changed');

export const StaffDeleted = defineDomainEvent<{ staffId: string }>(
  'staff.deleted',
);

/** Shifts of a period replaced. */
export const StaffShiftsUpdated = defineDomainEvent<{
  staffId: string;
  /** ISO dates of the replaced period. */
  from: string;
  to: string;
}>('staff.shifts-updated');
