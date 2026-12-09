import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';

export interface StaffUpdatedPayload {
  changes: AuditFieldChange[];
  /** Personal prices changed in the same save; the field is the service title. */
  prices?: AuditFieldChange[];
}
