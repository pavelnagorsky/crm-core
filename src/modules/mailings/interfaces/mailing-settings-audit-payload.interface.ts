import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';

/** Journal entry of a change of the brand's mailing settings. */
export interface MailingSettingsAuditPayload {
  changes: AuditFieldChange[];
}
