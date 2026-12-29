import { BookingStatus, Prisma, StaffKind } from '@prisma/client';
import { RESOURCE_TERM_FORMS } from '../../location/terms/constants/term-forms.constants.js';
import { StaffNoticeCardBooking } from '../interfaces/staff-notice-card-booking.interface.js';

/** 12:41 in Minsk, the day before the visit of `cardBooking`. */
export const NOW = new Date('2026-12-04T09:41:00Z');

export const cardBookingItem: StaffNoticeCardBooking['items'][number] = {
  staffId: 's-olga',
  staffName: 'Ольга',
  staffKind: StaffKind.PERSON,
  staffUserId: 'olga',
  serviceId: 'manicure',
  serviceTitle: 'Маникюр с покрытием',
  stage: 0,
  people: 1,
  serviceDuration: 90,
  hourly: false,
};

/** A request for 5 December, 14:00-15:30 in Minsk. */
export function cardBooking(
  overrides: Partial<StaffNoticeCardBooking> = {},
): StaffNoticeCardBooking {
  return {
    id: 'b1',
    locationId: 'loc',
    status: BookingStatus.PENDING,
    deleted: false,
    viaBot: false,
    startAt: new Date('2026-12-05T11:00:00Z'),
    endAt: new Date('2026-12-05T12:30:00Z'),
    clientFirstName: 'Анна',
    clientLastName: 'Козлова',
    resourceTerm: RESOURCE_TERM_FORMS.TABLE,
    items: [cardBookingItem],
    version: 7,
    clientId: 'client',
    notes: 'Можно нюдовый?',
    phoneUnverified: false,
    cancelledBy: null,
    cancellationReason: null,
    groupSessionId: null,
    clientPhone: '+375291234567',
    internalNotes: null,
    total: new Prisma.Decimal(45),
    steps: [],
    late: null,
    ...overrides,
  };
}
