import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';

/** Journal entry of a one-off mailing: who it goes to, and what happened. */
export interface MailingCampaignAuditPayload {
  audience: string;
  queued?: number;
  skipped?: number;
  /** ISO instant of a planned mailing. */
  scheduledAt?: string;
  changes?: AuditFieldChange[];
}
