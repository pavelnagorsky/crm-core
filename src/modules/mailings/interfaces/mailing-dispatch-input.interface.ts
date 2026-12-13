import { MailingScenarioType } from '@prisma/client';
import { SmsMailingKind } from '../../client-notifications/interfaces/sms-mailing-kind.interface.js';
import { MailingLocation } from './mailing-location.interface.js';

/** One mailing message to decide: queue it or record why it is skipped. */
export interface MailingDispatchInput {
  brandId: string;
  brandLocationIds: readonly string[];
  clientId: string;
  /** A scenario message; null for a one-off mailing. */
  scenario: MailingScenarioType | null;
  campaignId: string | null;
  occasionKey: string;
  kind: SmsMailingKind;
  /** The sending location; null when the client has none (skipped). */
  location: MailingLocation | null;
  template: string;
  /** {service} and {staff} of the text; empty for a one-off mailing. */
  service: string;
  staff: string;
  /** What the link opens. */
  serviceId: string | null;
  staffId: string | null;
  priceRuleId: string | null;
  utmCampaign: string;
  frequencyDays: number;
  now: Date;
}
