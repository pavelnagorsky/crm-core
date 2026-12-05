import { AbonementSmsValues } from './abonement-sms-values.interface.js';

/** An SMS about an abonement to queue from a location. */
export interface QueueAbonementSmsInput {
  accountId: string;
  /** The location the SMS goes from: its connection, zone and brand name. */
  locationId: string;
  phone: string;
  clientName: string | null;
  values: AbonementSmsValues;
}
