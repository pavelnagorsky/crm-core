import {
  BookingChannel,
  BookingStatus,
  Prisma,
  StaffKind,
} from '@prisma/client';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';

/** A confirmed visit on 5 December 2026 at 15:00 in Minsk, booked by staff. */
export function noticeBooking(
  overrides: Partial<NoticeBooking> = {},
): NoticeBooking {
  return {
    id: 'b1',
    locationId: 'l1',
    version: 3,
    channel: BookingChannel.MANUAL,
    status: BookingStatus.CONFIRMED,
    startAt: new Date('2026-12-05T12:00:00Z'),
    endAt: new Date('2026-12-05T13:00:00Z'),
    createdAt: new Date('2026-12-01T07:00:00Z'),
    clientId: 'c1',
    clientPhone: '+375291112233',
    clientEmail: null,
    clientFirstName: 'Анна',
    clientLastName: 'Петрова',
    notifyClient: true,
    byAbonement: false,
    cancellationReason: null,
    groupSessionId: null,
    fromWaitlist: false,
    createdByUserId: 'u1',
    sessionCancelled: false,
    serviceTitle: 'Стрижка',
    staffNames: ['Ольга'],
    items: [
      {
        serviceTitle: 'Стрижка',
        stage: 0,
        staffId: 's1',
        staffName: 'Ольга',
        staffKind: StaffKind.PERSON,
        people: 1,
        serviceDuration: 60,
        hourly: false,
        customPrice: null,
        chargedPrice: new Prisma.Decimal(40),
      },
    ],
    ...overrides,
  };
}
