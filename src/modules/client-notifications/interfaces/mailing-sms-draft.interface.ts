import { SmsProviderKind } from '@prisma/client';
import { QueueMailingSmsInput } from './queue-mailing-sms-input.interface.js';

/** Everything a mailing SMS is built from. */
export interface MailingSmsDraft {
  input: QueueMailingSmsInput;
  /** Brand name. */
  salon: string;
  /** `klendo.by/r/Ab3dE7k`, or empty without a link. */
  link: string;
  provider: SmsProviderKind;
  sender: string;
  sendAt: Date;
}
