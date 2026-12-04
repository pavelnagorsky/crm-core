import { ActiveSmsConnection } from '../../sms-connection/interfaces/active-sms-connection.interface.js';

/** A connection SMS can go out through: ACTIVE with a sender name. */
export interface ReadySmsConnection extends ActiveSmsConnection {
  sender: string;
}
