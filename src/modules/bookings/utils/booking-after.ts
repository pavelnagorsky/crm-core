import { Prisma } from '@prisma/client';
import { BookingAfter } from '../interfaces/booking-after.interface.js';
import { servicesTotal } from '../rules/booking-services-total.rules.js';

/** What `toBookingAfter` reads; selected by `BookingEventsService` after the change. */
export const BOOKING_AFTER_SELECT = {
  clientId: true,
  status: true,
  startAt: true,
  endAt: true,
  groupSessionId: true,
  partySize: true,
  items: {
    select: {
      staffId: true,
      serviceId: true,
      customPrice: true,
      chargedPrice: true,
    },
  },
} satisfies Prisma.BookingSelect;

export type BookingAfterRow = Prisma.BookingGetPayload<{
  select: typeof BOOKING_AFTER_SELECT;
}>;

export function toBookingAfter(booking: BookingAfterRow): BookingAfter {
  return {
    clientId: booking.clientId,
    status: booking.status,
    startAt: booking.startAt.toISOString(),
    endAt: booking.endAt.toISOString(),
    staffIds: [...new Set(booking.items.map((item) => item.staffId))],
    serviceIds: booking.items.map((item) => item.serviceId),
    groupSessionId: booking.groupSessionId,
    partySize: booking.partySize,
    servicesTotal: servicesTotal(booking.items).toFixed(2),
  };
}
