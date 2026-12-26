import { RESOURCE_TERM_FORMS } from '../../location/terms/constants/term-forms.constants.js';
import {
  BookingStatus,
  StaffNotificationKind,
  StaffKind,
} from '@prisma/client';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { StaffBookingEvent } from '../../notifications/enums/staff-booking-event.enum.js';
import { StaffNoticeBooking } from '../interfaces/staff-notice-booking.interface.js';
import { StaffNotificationEmailContext } from '../interfaces/staff-notification-email-context.interface.js';
import { clientBookingRescheduled } from './client-booking-rescheduled.definition.js';

function notice(status: BookingStatus): StaffNoticeBooking {
  return {
    id: 'b1',
    locationId: 'l1',
    status,
    deleted: false,
    viaBot: false,
    startAt: new Date('2026-12-06T10:00:00Z'),
    endAt: new Date('2026-12-06T11:00:00Z'),
    clientFirstName: 'Анна',
    clientLastName: 'Петрова',
    resourceTerm: RESOURCE_TERM_FORMS.TABLE,
    items: [
      {
        staffId: 's1',
        staffName: 'Ольга',
        staffKind: StaffKind.PERSON,
        staffUserId: 'u1',
        serviceId: 'sv1',
        serviceTitle: 'Стрижка',
        stage: 0,
        people: 1,
        serviceDuration: 60,
        hourly: false,
      },
    ],
  };
}

const event = {
  id: 'e1',
  type: 'booking.rescheduled',
  version: 1,
  occurredAt: '2026-12-04T12:00:00.000Z',
  brandId: 'br1',
  locationId: 'l1',
  actor: { name: 'Анна', role: AuditActorRole.CLIENT },
  subject: { type: 'BOOKING', id: 'b1' },
  data: {
    bookingId: 'b1',
    before: { startAt: '2026-12-05T10:00:00.000Z' },
    changed: [],
    previousServicesTotal: '40.00',
  },
};

async function content(status: BookingStatus) {
  const composed = await clientBookingRescheduled.compose(
    event as never,
    {
      booking: vi.fn().mockResolvedValue(notice(status)),
    } as never,
  );
  return composed!.content({} as never)!;
}

function emailEvent(data: unknown): StaffBookingEvent {
  const message = clientBookingRescheduled.spec.email!({
    kind: StaffNotificationKind.BOOKING_CHANGED,
    byClient: true,
    data,
    link: { type: 'BOOKING', locationId: 'l1', bookingId: 'b1' },
    recipientEmail: 'olga@example.com',
    recipientFirstName: 'Ольга',
    locationName: null,
    timezone: 'Europe/Minsk',
    frontendDomain: 'https://klendo.by',
  } as StaffNotificationEmailContext);
  return (message!.toEmail().data as { variant: StaffBookingEvent }).variant;
}

describe('clientBookingRescheduled', () => {
  it('asks staff to confirm the new time when the move waits for them', async () => {
    const { data } = await content(BookingStatus.PENDING);
    expect(data).toMatchObject({
      kind: StaffNotificationKind.BOOKING_CHANGED,
      previousStartAt: '2026-12-05T10:00:00.000Z',
      awaitsConfirmation: true,
    });
    expect(emailEvent(data)).toBe(
      StaffBookingEvent.RESCHEDULED_BY_CLIENT_PENDING,
    );
  });

  it('only tells of the move otherwise', async () => {
    const { data } = await content(BookingStatus.CONFIRMED);
    expect(data).toMatchObject({ awaitsConfirmation: false });
    expect(emailEvent(data)).toBe(StaffBookingEvent.RESCHEDULED_BY_CLIENT);
  });
});
