import { SmsProviderKind } from '@prisma/client';
import { QueueBonusSmsInput } from './queue-bonus-sms-input.interface.js';

/** Everything an SMS about bonuses or a level is built from. */
export interface BonusSmsDraft {
  input: QueueBonusSmsInput;
  template: string;
  /** Brand name. */
  salon: string;
  provider: SmsProviderKind;
  sender: string | null;
  sendAt: Date;
}
