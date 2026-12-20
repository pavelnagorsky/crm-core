import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';

/** GROUP_SESSION_CREATED, _UPDATED, _CANCELLED: one entry per action, on the session it started from. */
export interface GroupSessionAuditPayload {
  serviceTitle: string;
  /** ISO instants of the session. */
  startAt: string;
  endAt: string;
  /** Created: who leads it and how many seats it has. */
  staffName?: string;
  seats?: number;
  /** Created as a series: ISO weekdays and the last day, YYYY-MM-DD; null - no end date. */
  weekdays?: number[];
  endsOn?: string | null;
  /** The action took this session and the later ones of its series. */
  following?: boolean;
  changes?: AuditFieldChange[];
  reason?: string | null;
}
