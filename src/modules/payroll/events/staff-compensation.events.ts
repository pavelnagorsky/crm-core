import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** A new version of the pay plan of a master. Subject: `STAFF`. */
export const StaffCompensationUpdated = defineDomainEvent<{
  staffId: string;
  planId: string;
}>('staff-compensation.updated');
