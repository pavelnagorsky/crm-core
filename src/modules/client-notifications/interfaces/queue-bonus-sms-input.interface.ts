import { BonusSmsValues } from './bonus-sms-values.interface.js';
import { SmsBonusKind } from './sms-bonus-kind.interface.js';

/** An SMS about bonuses or a level to queue from a location. */
export interface QueueBonusSmsInput {
  kind: SmsBonusKind;
  /** The bonus account. */
  accountId: string;
  /** The location the SMS goes from: its connection, zone, brand name, switch and text. */
  locationId: string;
  phone: string;
  clientName: string | null;
  values: BonusSmsValues;
  /** A manual grant with an SMS: sent whatever the switch of the kind. */
  ignoreSwitch?: boolean;
}
