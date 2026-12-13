import { MAILING_ATTRIBUTION_DAYS } from '../constants/mailing.constants.js';
import { MailingAttributionBooking } from '../interfaces/mailing-attribution-booking.interface.js';
import { MailingAttributionSend } from '../interfaces/mailing-attribution-send.interface.js';

const DAY_MS = 86_400_000;

/**
 * Last touch (docs/mailings-plan.md, section 13.2): a booking belongs to the client's latest
 * message sent before it was created, if it was created within 14 days of that message. One
 * booking belongs to one message; a message may get several bookings. Returns send id by
 * booking id. `sends` must hold every message of these clients that could be the latest one.
 */
export function attributeBookings(
  sends: readonly MailingAttributionSend[],
  bookings: readonly MailingAttributionBooking[],
): Map<string, string> {
  const byClient = new Map<string, MailingAttributionSend[]>();
  for (const send of sends) {
    const list = byClient.get(send.clientId) ?? [];
    list.push(send);
    byClient.set(send.clientId, list);
  }
  for (const list of byClient.values())
    list.sort((a, b) => b.sendAt.getTime() - a.sendAt.getTime());

  const result = new Map<string, string>();
  for (const booking of bookings) {
    const last = byClient
      .get(booking.clientId)
      ?.find((send) => send.sendAt < booking.createdAt);
    if (
      last &&
      booking.createdAt.getTime() <= last.sendAt.getTime() + MAILING_ATTRIBUTION_DAYS * DAY_MS
    )
      result.set(booking.id, last.id);
  }
  return result;
}
