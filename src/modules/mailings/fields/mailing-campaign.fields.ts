import type { FieldDescriptor } from '../../audit/interfaces/field-descriptor.interface.js';

/** What the journal shows of a change of a planned mailing. */
export type MailingCampaignAuditShape = {
  campaignAudience: string;
  campaignText: string;
  campaignPromotions: string;
  scheduledAt: string | null;
};

export const MAILING_CAMPAIGN_AUDIT_FIELDS: FieldDescriptor<MailingCampaignAuditShape>[] = [
  { key: 'campaignAudience' },
  { key: 'campaignText' },
  { key: 'campaignPromotions' },
  { key: 'scheduledAt', type: 'datetime' },
];
