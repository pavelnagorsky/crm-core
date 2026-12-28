import { LocationSmsReminder } from '@prisma/client';
import { SmsConnectionDto } from '../../sms-connection/dto/sms-connection.dto.js';
import { ClientNotificationsRow } from './client-notifications-row.interface.js';
import { SmsLengthContext } from './sms-length-context.interface.js';

/** Everything the «Клиентам» tab shows. */
export interface ClientNotificationsView {
  connection: SmsConnectionDto | null;
  row: ClientNotificationsRow;
  reminders: LocationSmsReminder[];
  lengthContext: SmsLengthContext;
  /** The location collects reviews: the review request row is active. */
  reviewsEnabled: boolean;
  /** The Telegram bot of the business opened to clients; null: none. */
  clientBot: { sendsNow: boolean } | null;
}
