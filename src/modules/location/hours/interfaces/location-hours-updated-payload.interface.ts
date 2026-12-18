import { AuditHoursDay } from './audit-hours-day.interface.js';
import { AuditHoursOverride } from './audit-hours-override.interface.js';

/** LOCATION_HOURS_UPDATED: the week or one special hours, before and after (null - none). */
export interface LocationHoursUpdatedPayload {
  week?: { before: AuditHoursDay[]; after: AuditHoursDay[] };
  override?: {
    before: AuditHoursOverride | null;
    after: AuditHoursOverride | null;
  };
}
