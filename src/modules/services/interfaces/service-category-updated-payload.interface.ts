import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';

export interface ServiceCategoryUpdatedPayload {
  changes: AuditFieldChange[];
}
