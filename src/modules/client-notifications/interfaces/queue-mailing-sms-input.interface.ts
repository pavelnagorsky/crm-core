import { MailingSmsValues } from './mailing-sms-values.interface.js';
import { SmsMailingKind } from './sms-mailing-kind.interface.js';

/** A mailing SMS to queue from a location (docs/mailings-api.md, section 5). */
export interface QueueMailingSmsInput {
  kind: SmsMailingKind;
  /** The location the SMS goes from: its connection, zone and brand name. */
  locationId: string;
  /** The client the delivery checks again before sending; null for a test to staff. */
  clientId: string | null;
  phone: string;
  /** Full name for the SMS log; null for a test. */
  clientName: string | null;
  /** The text of the scenario or the campaign, checked when it was saved. */
  template: string;
  values: MailingSmsValues;
  /** Code of the MailingLink `{link}` opens; null renders an empty link. */
  linkCode: string | null;
  /** When the SMS goes out, already moved out of the night; omitted - now, moved out of the night. */
  sendAt?: Date;
}
