import { BookingStatus, StaffNotificationKind } from '@prisma/client';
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
          items: [
            {
              staffId: 's1',
              staffName: 'Ольга',
              staffUserId: 'olga',
              serviceId: 'a',
              serviceTitle: 'Стрижка',
            },
            {
              staffId: 's1',
              staffName: 'Ольга',
              staffUserId: 'olga',
              serviceId: 'b',
              serviceTitle: 'Укладка',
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
      startAt: '2026-12-05T10:00:00.000Z',
      endAt: '2026-12-05T11:00:00.000Z',
      previousStartAt: '2026-12-05T09:00:00.000Z',
    });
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
