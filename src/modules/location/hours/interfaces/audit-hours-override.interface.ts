import { AuditHoursDay } from './audit-hours-day.interface.js';

export interface AuditHoursOverride {
  dateFrom: string;
  dateTo: string | null;
  label: string | null;
  /** All seven weekdays; every one closed - closed all the time. */
  days: AuditHoursDay[];
  closed: boolean;
}
