import { Prisma, StaffKind } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BookingNotificationData } from '../../notifications/interfaces/booking-notification-data.interface.js';
import { performerRows } from '../../notifications/rules/performer-rows.rules.js';
import { performerNames } from '../../staff/rules/performer-lines.rules.js';
import { BookingPriceChange } from '../../notifications/interfaces/booking-price-change.interface.js';
import { groupLinesForText } from '../../bookings/rules/booking-lines-text.rules.js';
import { NoticeBookingItem } from '../interfaces/notice-booking-item.interface.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { LocationTerms } from '../../location/terms/interfaces/location-terms.interface.js';
import { capitalizeTerm } from '../../location/terms/rules/location-terms.rules.js';

/** What the email about a booking shows: its current services, masters and time. */
export function bookingEmailData(
  booking: NoticeBooking,
  clientEmail: string,
  timezone: string,
  terms: LocationTerms,
): BookingNotificationData {
  return {
    id: booking.id,
    locationId: booking.locationId,
    clientEmail,
    clientFirstName: booking.clientFirstName,
    clientLastName: booking.clientLastName,
    serviceTitle: groupLinesForText(booking.items, terms.resource).join(', '),
    performers: performerRows(booking.items, {
      [StaffKind.PERSON]: capitalizeTerm(terms.person.nom),
      [StaffKind.RESOURCE]: capitalizeTerm(terms.resource.nom),
    }),
    // Reviews and SMS speak only about people.
    personNames: performerNames(booking.items, StaffKind.PERSON).join(', '),
    startAt: booking.startAt,
    endAt: booking.endAt,
    timezone,
  };
}

/** What the client pays for the services: the sum of customPrice ?? chargedPrice. */
export function servicesTotal(
  items: readonly Pick<NoticeBookingItem, 'customPrice' | 'chargedPrice'>[],
): Prisma.Decimal {
  return items.reduce(
    (sum, item) => sum.plus(item.customPrice ?? item.chargedPrice),
    MoneyUtils.decimal(0),
  );
}

/** The new price of a move, when it differs from the total before it (a decimal string). */
export function bookingPriceChange(
  items: readonly NoticeBookingItem[],
  previousTotal: string | null,
  currency: string,
): BookingPriceChange | null {
  if (previousTotal === null) return null;
  const previous = MoneyUtils.decimal(previousTotal);
  const total = servicesTotal(items);
  if (total.equals(previous)) return null;
  const money = (amount: Prisma.Decimal) =>
    MoneyUtils.formatCurrencyShort(MoneyUtils.format(amount), currency);
  return { price: money(total), previousPrice: money(previous) };
}
