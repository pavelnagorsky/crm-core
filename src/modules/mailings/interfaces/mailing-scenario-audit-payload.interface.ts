import { MailingScenarioType } from '@prisma/client';
import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';

/** Journal entry of a scenario change. */
export interface MailingScenarioAuditPayload {
  scenario: MailingScenarioType;
  changes: AuditFieldChange[];
}
