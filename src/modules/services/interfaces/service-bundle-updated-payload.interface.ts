import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';

export interface ServiceBundleUpdatedPayload {
  changes: AuditFieldChange[];
  currency?: string;
}
