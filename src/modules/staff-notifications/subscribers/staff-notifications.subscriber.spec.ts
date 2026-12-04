import {
  BookingStatus,
  ProductUnit,
  SmsProviderKind,
  StaffNotificationKind,
} from '@prisma/client';
import { SmsServiceError } from '../../../shared/sms/enums/sms-service-error.enum.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { StaffNoticeBooking } from '../interfaces/staff-notice-booking.interface.js';
import { StaffNotificationsSubscriber } from './staff-notifications.subscriber.js';

const START = new Date('2026-12-05T10:00:00Z');
const END = new Date('2026-12-05T11:00:00Z');

function booking(staffUserId: string | null): StaffNoticeBooking {
  return {
    id: 'b1',
    locationId: 'loc',
    status: BookingStatus.CONFIRMED,
    deleted: false,
    startAt: START,
    endAt: END,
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

function event(
  type: string,
  data: unknown,
  actor: DomainEventMessage['actor'] = {
    name: 'Анна',
    role: AuditActorRole.CLIENT,
  },
): DomainEventMessage {
  return {
    id: 'event-1',
    type,
    version: 1,
    occurredAt: '2026-12-02T09:00:00.000Z',
    brandId: 'brand',
    locationId: 'loc',
    actor,
    subject: null,
    data,
  };
}

const maria = { id: 'maria', name: 'Мария', role: AuditActorRole.STAFF };

const before = {
  status: BookingStatus.CONFIRMED,
  startAt: START.toISOString(),
  endAt: END.toISOString(),
  staffIds: ['s-olga'],
  serviceIds: ['haircut'],
};

function setup(current: StaffNoticeBooking | null = booking('dmitry')) {
  const tx = {};
  const rows = {
    transaction: vi.fn(async (work: (value: typeof tx) => unknown) => work(tx)),
    lockBooking: vi.fn(),
    usersWithSource: vi.fn().mockResolvedValue(new Set()),
    findWaitingChanges: vi.fn().mockResolvedValue([]),
    postpone: vi.fn(),
    createChange: vi.fn(async (change: { userId: string }) => ({
      id: `row-${change.userId}`,
      userId: change.userId,
    })),
    createDrafts: vi.fn(
      async (_draft: unknown, _origin: unknown, userIds: string[]) =>
        userIds.map((userId) => ({ id: `row-${userId}`, userId })),
    ),
  };
  const settings = { findMany: vi.fn().mockResolvedValue(new Map()) };
  const reader = {
    booking: vi.fn().mockResolvedValue(current),
    staffUserIds: vi.fn().mockResolvedValue(['olga']),
    review: vi.fn(),
    locationBrands: vi.fn().mockResolvedValue(new Map([['loc', 'brand']])),
  };
  const access = {
    bookingReaders: vi.fn().mockResolvedValue(
      new Map([
        [
          'maria',
          {
            all: true,
            manageSettings: true,
            inventory: true,
            locationCount: 1,
          },
        ],
        [
          'olga',
          {
            all: false,
            manageSettings: false,
            inventory: false,
            locationCount: 1,
          },
        ],
        [
          'dmitry',
          {
            all: false,
            manageSettings: false,
            inventory: false,
            locationCount: 1,
          },
        ],
      ]),
    ),
  };
  const queue = { send: vi.fn() };
  const subscriber = new StaffNotificationsSubscriber(
    rows as never,
    settings as never,
    reader as never,
    access as never,
    queue as never,
  );
  return { subscriber, rows, reader, queue, tx };
}

describe('StaffNotificationsSubscriber', () => {
  it('a colleague reassigning a booking folds into a row per master, 2 minutes later', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T09:00:00Z'));
    try {
      const { subscriber, rows, queue, tx } = setup();
      rows.findWaitingChanges.mockResolvedValue([
        { id: 'row-olga', userId: 'olga' },
      ]);
      await subscriber.handle(
        event('booking.updated', { bookingId: 'b1', before }, maria),
      );
      const deliverAt = new Date('2026-12-02T09:02:00Z');
      expect(rows.postpone).toHaveBeenCalledWith(['row-olga'], deliverAt, tx);
      expect(rows.createChange).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          userId: 'dmitry',
          brandId: 'brand',
          locationId: 'loc',
          bookingId: 'b1',
          sourceEventId: 'event-1',
          baseline: expect.objectContaining({ staffUserIds: ['olga'] }),
          link: {
            type: StaffNotificationLinkType.BOOKING,
            locationId: 'loc',
            bookingId: 'b1',
          },
        }),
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
    const { subscriber, rows } = setup();
    await subscriber.handle(
      event(
        'booking.created',
        { bookingId: 'b1', status: BookingStatus.CONFIRMED },
        { id: 'dmitry', name: 'Дмитрий', role: AuditActorRole.STAFF },
      ),
    );
    expect(rows.createChange).not.toHaveBeenCalled();
  });

  it('a redelivered change finds its rows by the event and does nothing', async () => {
    const { subscriber, rows, queue } = setup();
    rows.usersWithSource.mockResolvedValue(new Set(['olga', 'dmitry']));
    await subscriber.handle(
      event('booking.updated', { bookingId: 'b1', before }, maria),
    );
    expect(rows.findWaitingChanges).not.toHaveBeenCalled();
    expect(rows.createChange).not.toHaveBeenCalled();
    expect(queue.send).not.toHaveBeenCalled();
  });

  it('a price edit or a confirmed request tells the masters nothing', async () => {
    const { subscriber, rows } = setup();
    await subscriber.handle(
      event(
        'booking.confirmed',
        {
          bookingId: 'b1',
          before: {
            ...before,
            status: BookingStatus.PENDING,
            staffIds: ['s-dmitry'],
          },
        },
        maria,
      ),
    );
    expect(rows.transaction).not.toHaveBeenCalled();
  });

  it('a cancelled booking brought back by a status change folds for its master', async () => {
    const { subscriber, rows } = setup();
    rows.usersWithSource.mockResolvedValue(new Set());
    await subscriber.handle(
      event(
        'booking.status-changed',
        {
          bookingId: 'b1',
          from: BookingStatus.CANCELLED,
          to: BookingStatus.CONFIRMED,
        },
        maria,
      ),
    );
    expect(rows.createChange).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'dmitry',
        baseline: expect.objectContaining({ status: BookingStatus.CANCELLED }),
      }),
      expect.any(Date),
      expect.anything(),
    );
  });

  it('a client cancel reaches the master and the location at once', async () => {
    const { subscriber, rows } = setup();
    await subscriber.handle(
      event('booking.cancelled', { bookingId: 'b1', before, reason: null }),
    );
    expect(rows.createDrafts).toHaveBeenCalledWith(
      expect.objectContaining({
        locationId: 'loc',
        bookingId: 'b1',
        data: {
          kind: StaffNotificationKind.BOOKING_CANCELLED,
          clientName: 'Анна К.',
          serviceTitle: 'Стрижка',
          staffName: 'Дмитрий',
          startAt: START.toISOString(),
          endAt: END.toISOString(),
          previousStartAt: null,
        },
        link: {
          type: StaffNotificationLinkType.BOOKING,
          locationId: 'loc',
          bookingId: 'b1',
        },
      }),
      {
        sourceEventId: 'event-1',
        brandId: 'brand',
        kind: StaffNotificationKind.BOOKING_CANCELLED,
        byClient: true,
      },
      ['maria', 'dmitry'],
      expect.any(Date),
      expect.anything(),
    );
  });

  it('a client reschedule keeps the start before the move', async () => {
    const { subscriber, rows } = setup();
    await subscriber.handle(
      event('booking.rescheduled', {
        bookingId: 'b1',
        before: { ...before, startAt: '2026-12-05T08:00:00.000Z' },
        previousServicesTotal: '45.00',
      }),
    );
    expect(rows.createDrafts).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: StaffNotificationKind.BOOKING_CHANGED,
          previousStartAt: '2026-12-05T08:00:00.000Z',
        }),
      }),
      expect.objectContaining({ kind: StaffNotificationKind.BOOKING_CHANGED }),
      expect.any(Array),
      expect.any(Date),
      expect.anything(),
    );
  });

  it('a redelivered event queues only the rows created now', async () => {
    const { subscriber, rows, queue } = setup();
    rows.createDrafts.mockResolvedValue([]);
    await subscriber.handle(
      event('booking.created', {
        bookingId: 'b1',
        status: BookingStatus.PENDING,
      }),
    );
    expect(rows.createDrafts).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: StaffNotificationKind.BOOKING_REQUESTED,
        }),
      }),
      expect.objectContaining({ sourceEventId: 'event-1' }),
      expect.any(Array),
      expect.any(Date),
      expect.anything(),
    );
    expect(queue.send).toHaveBeenCalledWith([], expect.anything());
  });

  it('a client action on a deleted booking tells nobody', async () => {
    const { subscriber, rows } = setup({ ...booking('dmitry'), deleted: true });
    await subscriber.handle(
      event('booking.confirmed', { bookingId: 'b1', before }),
    );
    expect(rows.createDrafts).not.toHaveBeenCalled();
  });

  it('a broken SMS service reaches those who manage the location at once, without a booking', async () => {
    const { subscriber, rows } = setup();
    await subscriber.handle(
      event(
        'sms.service-failed',
        {
          provider: SmsProviderKind.ROCKET_SMS,
          error: SmsServiceError.NO_MONEY,
        },
        { name: 'Система', role: AuditActorRole.SYSTEM },
      ),
    );
    expect(rows.createDrafts).toHaveBeenCalledWith(
      {
        locationId: 'loc',
        bookingId: null,
        reviewId: null,
        ownUserIds: [],
        data: {
          kind: StaffNotificationKind.SMS_SERVICE_FAILED,
          smsProvider: SmsProviderKind.ROCKET_SMS,
          smsError: SmsServiceError.NO_MONEY,
        },
        link: {
          type: StaffNotificationLinkType.SMS_CONNECTION,
          locationId: 'loc',
        },
      },
      expect.objectContaining({ byClient: false }),
      ['maria'],
      expect.any(Date),
      expect.anything(),
    );
  });

  it('low stock lists the products by name to everyone who sees the stock, its author too', async () => {
    const { subscriber, rows } = setup();
    const product = (name: string) => ({
      productId: name,
      name,
      unit: ProductUnit.PIECE,
      quantityOnHand: '1.000',
      reorderLevel: '2.000',
    });
    await subscriber.handle(
      event(
        'inventory.stock-fell',
        { products: [product('Шампунь'), product('Бальзам')] },
        maria,
      ),
    );
    expect(rows.createDrafts).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          kind: StaffNotificationKind.LOW_STOCK,
          products: [
            {
              name: 'Бальзам',
              unit: ProductUnit.PIECE,
              quantityOnHand: '1.000',
              reorderLevel: '2.000',
            },
            {
              name: 'Шампунь',
              unit: ProductUnit.PIECE,
              quantityOnHand: '1.000',
              reorderLevel: '2.000',
            },
          ],
        },
        link: {
          type: StaffNotificationLinkType.INVENTORY_LOW_STOCK,
          locationId: 'loc',
        },
      }),
      expect.anything(),
      ['maria'],
      expect.any(Date),
      expect.anything(),
    );
  });

  it('a review without a booking leads to the reviews', async () => {
    const { subscriber, rows, reader } = setup();
    reader.review.mockResolvedValue({
      id: 'r1',
      locationId: 'loc',
      bookingId: null,
      rating: 5,
      authorFirstName: 'Анна',
      authorLastName: 'Козлова',
      staffIds: ['s-olga'],
      imported: false,
    });
    await subscriber.handle(
      event('review.created', { reviewId: 'r1', bookingId: null, rating: 5 }),
    );
    expect(rows.createDrafts).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewId: 'r1',
        ownUserIds: ['olga'],
        data: {
          kind: StaffNotificationKind.REVIEW_CREATED,
          rating: 5,
          clientName: 'Анна К.',
          serviceTitle: null,
          staffName: null,
          startAt: null,
          endAt: null,
        },
        link: { type: StaffNotificationLinkType.REVIEWS, locationId: 'loc' },
      }),
      expect.objectContaining({ byClient: true }),
      ['maria', 'olga'],
      expect.any(Date),
      expect.anything(),
    );
  });

  it('a failure reaches pg-boss, which retries the event', async () => {
    const { subscriber, reader } = setup();
    reader.booking.mockRejectedValue(new Error('db down'));
    await expect(
      subscriber.handle(
        event('booking.created', {
          bookingId: 'b1',
          status: BookingStatus.CONFIRMED,
        }),
      ),
    ).rejects.toThrow('db down');
  });
});
