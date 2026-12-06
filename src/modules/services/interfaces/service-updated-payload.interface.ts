import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';

export interface ServiceUpdatedPayload {
  changes: AuditFieldChange[];
  currency?: string;
}
