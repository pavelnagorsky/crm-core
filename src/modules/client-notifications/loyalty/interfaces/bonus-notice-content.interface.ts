import { SmsBonusKind } from '../../interfaces/sms-bonus-kind.interface.js';
import { BonusSmsValues } from '../../interfaces/bonus-sms-values.interface.js';
import { BonusEmailData } from '../../../notifications/interfaces/bonus-email-data.interface.js';

/** One bonus notice ready to queue: the SMS values and the email data of one account. */
export interface BonusNoticeContent {
  kind: SmsBonusKind;
  sms: BonusSmsValues;
  /** Formatted for an email; without the common fields the service fills. */
  email: Omit<BonusEmailData, 'locationId' | 'accountId' | 'recipientFirstName' | 'link'>;
  /** A manual grant: the SMS goes whatever its switch, no email. */
  manual?: boolean;
}
