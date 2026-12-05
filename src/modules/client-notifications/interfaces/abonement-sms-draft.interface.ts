import { SmsProviderKind } from '@prisma/client';
import { AbonementSmsValues } from './abonement-sms-values.interface.js';
import { QueueAbonementSmsInput } from './queue-abonement-sms-input.interface.js';

/** Everything an SMS about an abonement is built from. */
export interface AbonementSmsDraft {
  input: QueueAbonementSmsInput;
  template: string;
  /** Brand name. */
  salon: string;
  values: AbonementSmsValues;
  provider: SmsProviderKind;
  sender: string | null;
  sendAt: Date;
}
