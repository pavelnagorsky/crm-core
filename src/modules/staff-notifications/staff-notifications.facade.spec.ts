import {
  BookingStatus,
  SmsProviderKind,
  StaffNotificationEvent,
} from '@prisma/client';
import { SmsServiceError } from '../../shared/sms/enums/sms-service-error.enum.js';
import { StaffNoticeBooking } from './interfaces/staff-notice-booking.interface.js';
import { StaffNotificationsFacade } from './staff-notifications.facade.js';
import { StaffBookingAction } from './enums/staff-booking-action.enum.js';

const START = new Date('2026-12-05T10:00:00Z');

function booking(staffUserId: string | null): StaffNoticeBooking {
  return {
    id: 'b1',
    locationId: 'loc',
    status: BookingStatus.CONFIRMED,
    deleted: false,
    startAt: START,
    endAt: new Date('2026-12-05T11:00:00Z'),
    clientFirstName: 'Анна',
    clientLastName: 'Козлова',
    items: [
      {
        staffId: 's-dmitry',
        staffName: 'Дмитрий',
        staffUserId,
        serviceId: 'haircut',
        serviceTitle: 'Стрижка',
      },
    ],
  };
}

function setup(current: StaffNoticeBooking | null = booking('dmitry')) {
  const tx = {};
  const rows = {
    transaction: vi.fn(async (work: (value: typeof tx) => unknown) => work(tx)),
    lockBooking: vi.fn(),
    findWaitingChanges: vi.fn().mockResolvedValue([]),
    postpone: vi.fn(),
    createChange: vi.fn(async (userId: string) => ({
      id: `row-${userId}`,
      userId,
    })),
    createDrafts: vi.fn(async (_draft: unknown, userIds: string[]) =>
      userIds.map((userId) => ({ id: `row-${userId}`, userId })),
    ),
  };
  const settings = { findMany: vi.fn().mockResolvedValue(new Map()) };
  const reader = {
    booking: vi.fn().mockResolvedValue(current),
    staffUserIds: vi.fn().mockResolvedValue(['olga']),
  };
  const access = {
    bookingReaders: vi.fn().mockResolvedValue(
      new Map([
        ['maria', { all: true, manageSettings: true, locationCount: 1 }],
        ['olga', { all: false, manageSettings: false, locationCount: 1 }],
        ['dmitry', { all: false, manageSettings: false, locationCount: 1 }],
      ]),
    ),
  };
  const queue = { send: vi.fn() };
  const facade = new StaffNotificationsFacade(
    rows as never,
    settings as never,
    reader as never,
    access as never,
    queue as never,
  );
  return { facade, rows, reader, queue, tx };
}

describe('StaffNotificationsFacade', () => {
  it('a colleague reassigning a booking folds into a row per master, 2 minutes later', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T09:00:00Z'));
    try {
      const { facade, rows, queue, tx } = setup();
      rows.findWaitingChanges.mockResolvedValue([
        { id: 'row-olga', userId: 'olga' },
      ]);
      await facade.staffBookingChange(
        'b1',
        {
          status: BookingStatus.CONFIRMED,
          startAt: START,
          endAt: new Date('2026-12-05T11:00:00Z'),
          staffIds: ['s-olga'],
          serviceIds: ['haircut'],
        },
        'maria',
      );
      const deliverAt = new Date('2026-12-02T09:02:00Z');
      expect(rows.postpone).toHaveBeenCalledWith(['row-olga'], deliverAt, tx);
      expect(rows.createChange).toHaveBeenCalledExactlyOnceWith(
        'dmitry',
        'loc',
        'b1',
        expect.objectContaining({ staffUserIds: ['olga'] }),
        deliverAt,
        tx,
      );
      expect(queue.send).toHaveBeenCalledWith(
        [
          { notificationId: 'row-olga', startAfter: deliverAt },
          { notificationId: 'row-dmitry', startAfter: deliverAt },
        ],
        tx,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('the author of the change is never told', async () => {
    const { facade, rows } = setup();
    await facade.staffBookingChange('b1', null, 'dmitry');
    expect(rows.createChange).not.toHaveBeenCalled();
  });

  it('a client cancel reaches the master and the location at once', async () => {
    const { facade, rows } = setup();
    await facade.clientBookingAction('b1', StaffBookingAction.CANCELLED);
    expect(rows.createDrafts).toHaveBeenCalledWith(
      expect.objectContaining({
        event: StaffNotificationEvent.BOOKING_CANCELLED,
        byClient: true,
        payload: expect.objectContaining({ clientName: 'Анна К.' }),
      }),
      ['maria', 'dmitry'],
      expect.any(Date),
      expect.anything(),
    );
  });

  it('a broken SMS service reaches those who manage the location at once, without a booking', async () => {
    const { facade, rows } = setup();
    await facade.smsServiceFailed(
      'loc',
      SmsProviderKind.ROCKET_SMS,
      SmsServiceError.NO_MONEY,
    );
    expect(rows.createDrafts).toHaveBeenCalledWith(
      expect.objectContaining({
        event: StaffNotificationEvent.SMS_SERVICE_FAILED,
        byClient: false,
        bookingId: null,
        payload: expect.objectContaining({
          smsProvider: SmsProviderKind.ROCKET_SMS,
          smsError: SmsServiceError.NO_MONEY,
          clientName: null,
          startAt: null,
        }),
      }),
      ['maria'],
      expect.any(Date),
      expect.anything(),
    );
  });

  it('never throws into the caller', async () => {
    const { facade, reader } = setup();
    reader.booking.mockRejectedValue(new Error('db down'));
    await expect(
      facade.clientBookingAction('b1', StaffBookingAction.CREATED),
    ).resolves.toBeUndefined();
  });
});
