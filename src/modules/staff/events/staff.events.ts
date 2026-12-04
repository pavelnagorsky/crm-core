import { StaffStatus } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';
import { EndingSchedule } from '../interfaces/ending-schedule.interface.js';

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

/**
 * At 10:00 of the location: active masters with services whose last shift is exactly 7 days
 * ahead and no shift follows. One event per location and day, only when there are any.
 * Stateless: a schedule extended later ends later and is announced again then. Actor SYSTEM.
 */
export const StaffScheduleEnding = defineDomainEvent<{
  staff: EndingSchedule[];
}>('staff.schedule-ending');
