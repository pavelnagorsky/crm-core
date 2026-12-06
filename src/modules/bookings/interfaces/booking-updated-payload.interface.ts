import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';

export interface BookingUpdatedPayload {
  changes: AuditFieldChange[];
  currency?: string;
  /** Items taken off an abonement by the system: FREEZE, TRANSFER, REFUND or SALE_VOIDED. */
  reason?: string;
}
