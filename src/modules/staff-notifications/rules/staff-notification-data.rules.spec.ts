import { RESOURCE_TERM_FORMS } from '../../location/terms/constants/term-forms.constants.js';
import { BookingStatus, StaffNotificationKind, StaffKind } from '@prisma/client';
import {
  decodeStaffNotificationCursor,
  encodeStaffNotificationCursor,
} from './staff-notification-cursor.rules.js';
import {
  bookingData,
  shortClientName,
} from './staff-notification-data.rules.js';

describe('shortClientName', () => {
  it('keeps the first name and the initial of the last name', () => {
    expect(shortClientName('Анна', 'козлова')).toBe('Анна К.');
    expect(shortClientName('Анна', '')).toBe('Анна');
    expect(shortClientName(' ', null)).toBeNull();
  });
});

describe('bookingData', () => {
  it('joins the services and masters once each and keeps the previous start', () => {
    expect(
      bookingData(
        StaffNotificationKind.BOOKING_CHANGED,
        {
          id: 'b1',
          locationId: 'loc',
          status: BookingStatus.CONFIRMED,
          deleted: false,
          startAt: new Date('2026-12-05T10:00:00Z'),
          endAt: new Date('2026-12-05T11:00:00Z'),
          clientFirstName: 'Анна',
          clientLastName: 'Козлова',
          resourceTerm: RESOURCE_TERM_FORMS.TABLE,
          items: [
            {
              staffId: 's1',
              staffName: 'Ольга',
              staffKind: StaffKind.PERSON,
              staffUserId: 'olga',
              serviceId: 'a',
              serviceTitle: 'Стрижка',
              stage: 0,
              people: 1,
              serviceDuration: 60,
              hourly: false,
            },
            {
              staffId: 's1',
              staffName: 'Ольга',
              staffKind: StaffKind.PERSON,
              staffUserId: 'olga',
              serviceId: 'b',
              serviceTitle: 'Укладка',
              stage: 1,
              people: 1,
              serviceDuration: 60,
              hourly: false,
            },
          ],
        },
        '2026-12-05T09:00:00.000Z',
      ),
    ).toEqual({
      kind: StaffNotificationKind.BOOKING_CHANGED,
      clientName: 'Анна К.',
      serviceTitle: 'Стрижка, Укладка',
      staffName: 'Ольга',
      resourceName: null,
      startAt: '2026-12-05T10:00:00.000Z',
      endAt: '2026-12-05T11:00:00.000Z',
      previousStartAt: '2026-12-05T09:00:00.000Z',
    });
  });
  it('names people and resources apart', () => {
    const line = (staffName: string, staffKind: StaffKind) => ({
      staffId: staffName,
      staffName,
      staffKind,
      staffUserId: null,
      serviceId: 'a',
      serviceTitle: 'Аренда',
      stage: 0,
      people: 1,
      serviceDuration: 60,
      hourly: false,
    });
    const data = bookingData(StaffNotificationKind.BOOKING_CREATED, {
      id: 'b1',
      locationId: 'loc',
      status: BookingStatus.CONFIRMED,
      deleted: false,
      startAt: new Date('2026-12-05T10:00:00Z'),
      endAt: new Date('2026-12-05T11:00:00Z'),
      clientFirstName: 'Анна',
      clientLastName: 'Козлова',
      resourceTerm: RESOURCE_TERM_FORMS.TABLE,
      items: [
        line('Ольга', StaffKind.PERSON),
        line('Пул 3', StaffKind.RESOURCE),
        line('Пул 4', StaffKind.RESOURCE),
      ],
    });
    expect(data.staffName).toBe('Ольга');
    expect(data.resourceName).toBe('Пул 3, Пул 4');
  });

  it('names the people of a company next to the service', () => {
    const line = (staffId: string) => ({
      staffId,
      staffName: staffId,
      staffKind: StaffKind.PERSON,
      staffUserId: null,
      serviceId: 'a',
      serviceTitle: 'Маникюр',
      stage: 0,
      people: 1,
      serviceDuration: 60,
      hourly: false,
    });
    expect(
      bookingData(StaffNotificationKind.BOOKING_CREATED, {
        id: 'b1',
        locationId: 'loc',
        status: BookingStatus.CONFIRMED,
        deleted: false,
        startAt: new Date('2026-12-05T10:00:00Z'),
        endAt: new Date('2026-12-05T11:00:00Z'),
        clientFirstName: 'Анна',
        clientLastName: 'Козлова',
        resourceTerm: RESOURCE_TERM_FORMS.TABLE,
        items: [line('Ольга'), line('Ирина')],
      }).serviceTitle,
    ).toBe('Маникюр · 2 человека');
  });
});

describe('staff notification cursor', () => {
  it('reads back what it wrote and refuses anything else', () => {
    const cursor = {
      deliveredAt: new Date('2026-12-02T10:00:00.123Z'),
      id: '5f1c',
    };
    expect(
      decodeStaffNotificationCursor(encodeStaffNotificationCursor(cursor)),
    ).toEqual(cursor);
    expect(decodeStaffNotificationCursor('garbage')).toBeNull();
  });
});
