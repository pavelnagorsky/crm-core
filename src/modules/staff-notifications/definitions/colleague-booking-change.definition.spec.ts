import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { BookingEventOrigin } from '../../bookings/enums/booking-event-origin.enum.js';
import { BookingCreated } from '../../bookings/events/booking.events.js';
import { colleagueBookingChange } from './colleague-booking-change.definition.js';

const told = (origin?: BookingEventOrigin) =>
  colleagueBookingChange.applies({
    id: 'e1',
    type: BookingCreated.type,
    actor: { name: 'Ирина', role: AuditActorRole.STAFF },
    data: { bookingId: 'b1', ...(origin && { origin }) },
  } as never);

describe('colleague-booking-change', () => {
  it('tells the master of a booking a colleague changed by itself', () => {
    expect(told()).toBe(true);
  });

  it.each(Object.values(BookingEventOrigin))(
    'says nothing of a booking changed with its session or series: %s',
    (origin) => expect(told(origin)).toBe(false),
  );
});
