import { RESOURCE_TERM_FORMS } from '../../location/terms/constants/term-forms.constants.js';
import {
  BookingStatus,
  ProductUnit,
  SmsProviderKind,
  StaffNotificationKind,
  SubscriptionNoticeKind,
  StaffKind,
} from '@prisma/client';
import { SmsServiceError } from '../../../shared/sms/enums/sms-service-error.enum.js';
import { StaffNotificationAccess } from '../../access/interfaces/staff-notification-access.interface.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { StaffNoticeBooking } from '../interfaces/staff-notice-booking.interface.js';
import { StaffNotificationAddressed } from '../interfaces/staff-notification-addressed.interface.js';
import { StaffNotificationsSubscriber } from './staff-notifications.subscriber.js';

const START = new Date('2026-12-05T10:00:00Z');
const END = new Date('2026-12-05T11:00:00Z');

function booking(staffUserId: string | null): StaffNoticeBooking {
  return {
    id: 'b1',
    locationId: 'loc',
    status: BookingStatus.CONFIRMED,
    deleted: false,
    viaBot: false,
    startAt: START,
    endAt: END,
    clientFirstName: 'Анна',
    clientLastName: 'Козлова',
    resourceTerm: RESOURCE_TERM_FORMS.TABLE,
    items: [
      {
        staffId: 's-dmitry',
        staffName: 'Дмитрий',
        staffKind: StaffKind.PERSON,
        staffUserId,
        serviceId: 'haircut',
        serviceTitle: 'Стрижка',
        stage: 0,
        people: 1,
        serviceDuration: 60,
        hourly: false,
      },
    ],
  };
}

const SYSTEM = { name: 'Система', role: AuditActorRole.SYSTEM };

function event(
  type: string,
  data: unknown,
  actor: DomainEventMessage['actor'] = {
    name: 'Анна',
    role: AuditActorRole.CLIENT,
  },
  place: { brandId?: string | null; locationId?: string | null } = {},
): DomainEventMessage {
  return {
    id: 'event-1',
    type,
    version: 1,
    occurredAt: '2026-12-02T09:00:00.000Z',
    brandId: place.brandId === undefined ? 'brand' : place.brandId,
    locationId: place.locationId === undefined ? 'loc' : place.locationId,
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

function access(
  overrides: Partial<StaffNotificationAccess>,
): StaffNotificationAccess {
  return {
    bookings: null,
    manageBookings: false,
    manageBlocks: false,
    manageSettings: false,
    inventory: false,
    loyalty: false,
    staffSchedule: false,
    manageTeam: false,
    owner: false,
    master: false,
    locationCount: 1,
    ...overrides,
  };
}

// Irina owns the brand, Maria runs «Центр», Olga and Dmitry are masters, Pavel keeps the stock.
const READERS = new Map([
  [
    'irina',
    access({
      bookings: 'ALL',
      manageBookings: true,
      manageSettings: true,
      inventory: true,
      loyalty: true,
      staffSchedule: true,
      manageTeam: true,
      owner: true,
    }),
  ],
  [
    'maria',
    access({
      bookings: 'ALL',
      manageBookings: true,
      manageSettings: true,
      inventory: true,
      manageTeam: true,
    }),
  ],
  ['olga', access({ bookings: 'OWN' })],
  ['dmitry', access({ bookings: 'OWN' })],
  ['pavel', access({ inventory: true })],
]);

function setup(current: StaffNoticeBooking | null = booking('dmitry')) {
  const tx = {};
  const rows = {
    transaction: vi.fn(async (work: (value: typeof tx) => unknown) => work(tx)),
    lockBooking: vi.fn(),
    findWaitingChanges: vi.fn().mockResolvedValue([]),
    postpone: vi.fn(),
    rebase: vi.fn(),
    createChange: vi.fn(async (change: { userId: string }) => ({
      id: `row-${change.userId}`,
      userId: change.userId,
    })),
    createRows: vi.fn(
      async (
        _place: unknown,
        _origin: unknown,
        addressed: StaffNotificationAddressed[],
      ) => addressed.map(({ userId }) => ({ id: `row-${userId}`, userId })),
    ),
  };
  const claimed = new Set<string>();
  const inbox = {
    claim: vi.fn(async (_tx: unknown, { id }: { id: string }, by: string) => {
      const isNew = !claimed.has(`${id} ${by}`);
      claimed.add(`${id} ${by}`);
      return isNew;
    }),
  };
  const settings = { findForTopic: vi.fn().mockResolvedValue(new Map()) };
  const reader = {
    booking: vi.fn().mockResolvedValue(current),
    staffUserIds: vi.fn().mockResolvedValue(['olga']),
    review: vi.fn(),
    transfer: vi.fn(),
    locationBrands: vi.fn().mockResolvedValue(new Map([['loc', 'brand']])),
  };
  const accessService = {
    staffNotificationReaders: vi.fn().mockResolvedValue(READERS),
    staffNotificationBrandReaders: vi
      .fn()
      .mockResolvedValue(
        new Map([...READERS].filter(([userId]) => userId !== 'pavel')),
      ),
  };
  const queue = { send: vi.fn() };
  const subscriber = new StaffNotificationsSubscriber(
    inbox as never,
    rows as never,
    settings as never,
    reader as never,
    accessService as never,
    queue as never,
    { liveLinks: vi.fn().mockResolvedValue(new Map()) } as never,
  );
  return { subscriber, rows, reader, queue, tx, accessService, settings };
}

/** The rows of the only createRows call: who got what. */
function addressed(
  rows: ReturnType<typeof setup>['rows'],
): StaffNotificationAddressed[] {
  expect(rows.createRows).toHaveBeenCalledOnce();
  return [...rows.createRows.mock.calls[0][2]].sort((a, b) =>
    a.userId.localeCompare(b.userId),
  );
}

const users = (rows: ReturnType<typeof setup>['rows']) =>
  addressed(rows).map((row) => row.userId);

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

  it('a folded change keeps the state before the FIRST change, whatever order the events came in', async () => {
    const { subscriber, rows, tx } = setup();
    rows.findWaitingChanges.mockResolvedValue([
      { id: 'row-olga', userId: 'olga' },
    ]);
    // The event of version 3 arrives first and made the row; the event of version 2 arrives later.
    const older = {
      ...event('booking.updated', { bookingId: 'b1', before }, maria),
      id: 'event-older',
      subject: { type: 'BOOKING', id: 'b1', version: 2 },
    };
    await subscriber.handle(older);
    expect(rows.rebase).toHaveBeenCalledWith(
      ['row-olga'],
      expect.objectContaining({ staffUserIds: ['olga'] }),
      2,
      tx,
    );
    expect(rows.createChange).toHaveBeenCalledWith(
      expect.objectContaining({ baselineVersion: 2 }),
      expect.any(Date),
      tx,
    );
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

  it('a master without booking read gets no folded change', async () => {
    const { subscriber, rows } = setup(booking('pavel'));
    await subscriber.handle(
      event(
        'booking.created',
        { bookingId: 'b1', status: BookingStatus.CONFIRMED },
        maria,
      ),
    );
    expect(rows.createChange).not.toHaveBeenCalled();
  });

  it('a redelivered change does nothing', async () => {
    const { subscriber, rows, queue } = setup();
    const change = event('booking.updated', { bookingId: 'b1', before }, maria);
    await subscriber.handle(change);
    expect(queue.send).toHaveBeenCalledTimes(1);
    rows.createChange.mockClear();
    await subscriber.handle(change);
    expect(rows.createChange).not.toHaveBeenCalled();
    expect(queue.send).toHaveBeenCalledTimes(1);
  });

  it('a redelivered event sends nothing again, though a row is gone with the bell off', async () => {
    const { subscriber, rows, queue } = setup();
    const created = event(
      'booking.created',
      { bookingId: 'b1', status: BookingStatus.CONFIRMED },
      maria,
    );
    await subscriber.handle(created);
    const sent = queue.send.mock.calls.length;
    expect(sent).toBeGreaterThan(0);
    const { length } = rows.createRows.mock.calls;
    await subscriber.handle(created);
    expect(rows.createRows.mock.calls).toHaveLength(length);
    expect(queue.send.mock.calls).toHaveLength(sent);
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
    const content = {
      data: {
        kind: StaffNotificationKind.BOOKING_CANCELLED,
        clientName: 'Анна К.',
        serviceTitle: 'Стрижка',
        staffName: 'Дмитрий',
        resourceName: null,
        startAt: START.toISOString(),
        endAt: END.toISOString(),
        previousStartAt: null,
      },
      link: {
        type: StaffNotificationLinkType.BOOKING,
        locationId: 'loc',
        bookingId: 'b1',
      },
    };
    expect(rows.createRows).toHaveBeenCalledWith(
      expect.objectContaining({ locationId: 'loc', bookingId: 'b1' }),
      {
        sourceEventId: 'event-1',
        brandId: 'brand',
        kind: StaffNotificationKind.BOOKING_CANCELLED,
        byClient: true,
      },
      expect.any(Array),
      expect.any(Date),
      expect.anything(),
    );
    expect(addressed(rows)).toEqual([
      { userId: 'dmitry', ...content },
      { userId: 'irina', ...content },
      { userId: 'maria', ...content },
    ]);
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
    expect(addressed(rows)[0].data).toMatchObject({
      kind: StaffNotificationKind.BOOKING_CHANGED,
      previousStartAt: '2026-12-05T08:00:00.000Z',
    });
  });

  it('a redelivered event queues only the rows created now', async () => {
    const { subscriber, rows, queue } = setup();
    rows.createRows.mockResolvedValue([]);
    await subscriber.handle(
      event('booking.created', {
        bookingId: 'b1',
        status: BookingStatus.PENDING,
      }),
    );
    expect(rows.createRows).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        sourceEventId: 'event-1',
        kind: StaffNotificationKind.BOOKING_REQUESTED,
      }),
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
    expect(rows.createRows).not.toHaveBeenCalled();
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
        SYSTEM,
      ),
    );
    expect(addressed(rows)).toEqual(
      ['irina', 'maria'].map((userId) => ({
        userId,
        data: {
          kind: StaffNotificationKind.SMS_SERVICE_FAILED,
          smsProvider: SmsProviderKind.ROCKET_SMS,
          smsError: SmsServiceError.NO_MONEY,
        },
        link: {
          type: StaffNotificationLinkType.SMS_CONNECTION,
          locationId: 'loc',
        },
      })),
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
    expect(users(rows)).toEqual(['irina', 'maria', 'pavel']);
    expect(addressed(rows)[0]).toMatchObject({
      data: {
        kind: StaffNotificationKind.LOW_STOCK,
        products: [{ name: 'Бальзам' }, { name: 'Шампунь' }],
      },
      link: {
        type: StaffNotificationLinkType.INVENTORY_LOW_STOCK,
        locationId: 'loc',
      },
    });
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
    expect(rows.createRows).toHaveBeenCalledWith(
      expect.objectContaining({ reviewId: 'r1', ownUserIds: ['olga'] }),
      expect.objectContaining({ byClient: true }),
      expect.any(Array),
      expect.any(Date),
      expect.anything(),
    );
    expect(users(rows)).toEqual(['irina', 'maria', 'olga']);
    expect(addressed(rows)[0]).toMatchObject({
      data: {
        kind: StaffNotificationKind.REVIEW_CREATED,
        rating: 5,
        clientName: 'Анна К.',
        serviceTitle: null,
      },
      link: { type: StaffNotificationLinkType.REVIEWS, locationId: 'loc' },
    });
  });

  describe('stage B', () => {
    it('a subscription reminder: the owners, a row of the whole brand', async () => {
      const { subscriber, rows, accessService, settings } = setup();
      await subscriber.handle(
        event(
          'billing.subscription-notice-due',
          {
            subscriptionId: 's1',
            kind: SubscriptionNoticeKind.TRIAL_ENDING,
            endsAt: '2026-12-07T00:00:00.000Z',
          },
          SYSTEM,
          { locationId: null },
        ),
      );
      expect(accessService.staffNotificationBrandReaders).toHaveBeenCalledWith(
        'brand',
        [],
      );
      expect(accessService.staffNotificationReaders).not.toHaveBeenCalled();
      expect(settings.findForTopic).toHaveBeenCalledWith(
        expect.any(Array),
        null,
        'brand',
        'SUBSCRIPTION',
      );
      expect(rows.createRows).toHaveBeenCalledWith(
        expect.objectContaining({ locationId: null }),
        expect.objectContaining({
          brandId: 'brand',
          kind: StaffNotificationKind.SUBSCRIPTION_NOTICE,
        }),
        expect.any(Array),
        expect.any(Date),
        expect.anything(),
      );
      expect(addressed(rows)).toEqual([
        {
          userId: 'irina',
          data: {
            kind: StaffNotificationKind.SUBSCRIPTION_NOTICE,
            notice: SubscriptionNoticeKind.TRIAL_ENDING,
            endsAt: '2026-12-07T00:00:00.000Z',
          },
          link: { type: StaffNotificationLinkType.BILLING },
        },
      ]);
    });

    it('unanswered requests: a master gets their requests, the location followers all, nobody an empty row', async () => {
      const { subscriber, rows } = setup();
      const request = (
        bookingId: string,
        staffUserIds: string[],
        clientName: string | null,
        startAt: string,
      ) => ({ bookingId, staffUserIds, clientName, startAt });
      await subscriber.handle(
        event(
          'booking.requests-unanswered',
          {
            day: '2026-12-04',
            requests: [
              request('b3', ['dmitry'], 'Олег Петров', '2026-12-04T15:00:00Z'),
              request('b1', ['olga'], 'Анна Козлова', '2026-12-04T09:00:00Z'),
              request('b2', ['olga'], null, '2026-12-04T12:00:00Z'),
              request('b4', ['olga'], 'Вера', '2026-12-04T16:00:00Z'),
              request('b5', [], 'Ян Л.', '2026-12-04T17:00:00Z'),
            ],
          },
          SYSTEM,
        ),
      );
      const link = {
        type: StaffNotificationLinkType.CALENDAR_DAY,
        locationId: 'loc',
        day: '2026-12-04',
      };
      const data = (count: number, clientNames: string[]) => ({
        kind: StaffNotificationKind.REQUESTS_UNANSWERED,
        day: '2026-12-04',
        count,
        clientNames,
      });
      const everything = data(5, ['Анна К.', 'Олег П.', 'Вера']);
      expect(addressed(rows)).toEqual([
        { userId: 'dmitry', data: data(1, ['Олег П.']), link },
        { userId: 'irina', data: everything, link },
        { userId: 'maria', data: everything, link },
        { userId: 'olga', data: data(3, ['Анна К.', 'Вера']), link },
      ]);
    });

    it('schedule ending: who changes the schedule gets all, a master only their line', async () => {
      const { subscriber, rows } = setup();
      await subscriber.handle(
        event(
          'staff.schedule-ending',
          {
            staff: [
              {
                staffId: 's-olga',
                userId: 'olga',
                name: 'Ольга',
                lastShiftDay: '2026-12-11',
              },
              {
                staffId: 's-dmitry',
                userId: 'dmitry',
                name: 'Дмитрий',
                lastShiftDay: '2026-12-11',
              },
              {
                staffId: 's-anna',
                userId: null,
                name: 'Анна',
                lastShiftDay: '2026-12-10',
              },
            ],
          },
          SYSTEM,
        ),
      );
      expect(addressed(rows)).toEqual([
        {
          userId: 'dmitry',
          data: {
            kind: StaffNotificationKind.SCHEDULE_ENDING,
            staff: [{ name: 'Дмитрий', lastShiftDay: '2026-12-11' }],
            own: true,
          },
          link: {
            type: StaffNotificationLinkType.STAFF_SCHEDULE,
            locationId: 'loc',
            staffId: 's-dmitry',
          },
        },
        {
          userId: 'irina',
          data: {
            kind: StaffNotificationKind.SCHEDULE_ENDING,
            staff: [
              { name: 'Анна', lastShiftDay: '2026-12-10' },
              { name: 'Дмитрий', lastShiftDay: '2026-12-11' },
              { name: 'Ольга', lastShiftDay: '2026-12-11' },
            ],
            own: false,
          },
          link: {
            type: StaffNotificationLinkType.STAFF_SCHEDULE,
            locationId: 'loc',
            staffId: null,
          },
        },
        expect.objectContaining({
          userId: 'olga',
          data: expect.objectContaining({ own: true }),
        }),
      ]);
    });

    it('SMS balance: those who manage the SMS connection', async () => {
      const { subscriber, rows } = setup();
      await subscriber.handle(
        event(
          'sms.balance-low',
          { smsLeft: 210, moneyLeft: null, daysLeft: 5 },
          SYSTEM,
        ),
      );
      expect(users(rows)).toEqual(['irina', 'maria']);
      expect(addressed(rows)[0]).toMatchObject({
        data: {
          kind: StaffNotificationKind.SMS_BALANCE_LOW,
          smsLeft: 210,
          moneyLeft: null,
          daysLeft: 5,
        },
        link: { type: StaffNotificationLinkType.SMS_CONNECTION },
      });
    });

    it('a transfer: who sees the stock at the destination, never its author', async () => {
      const { subscriber, rows, reader } = setup();
      reader.transfer.mockResolvedValue({
        id: 'doc1',
        sourceLocationName: 'Север',
        productCount: 5,
      });
      await subscriber.handle(
        event(
          'inventory.transfer-received',
          { documentId: 'doc1', sourceLocationId: 'north' },
          maria,
        ),
      );
      expect(users(rows)).toEqual(['irina', 'pavel']);
      expect(addressed(rows)[0]).toMatchObject({
        data: {
          kind: StaffNotificationKind.TRANSFER_RECEIVED,
          documentId: 'doc1',
          sourceLocationName: 'Север',
          productCount: 5,
        },
        link: {
          type: StaffNotificationLinkType.INVENTORY_DOCUMENT,
          locationId: 'loc',
          documentId: 'doc1',
        },
      });
    });

    it('a voided transfer that is gone tells nobody', async () => {
      const { subscriber, rows, reader } = setup();
      reader.transfer.mockResolvedValue(null);
      await subscriber.handle(
        event(
          'inventory.transfer-receipt-voided',
          { documentId: 'doc1', sourceLocationId: 'north' },
          maria,
        ),
      );
      expect(rows.createRows).not.toHaveBeenCalled();
    });

    it('an accepted location invitation: the inviter and the owners, not the person', async () => {
      const { subscriber, rows, accessService } = setup();
      await subscriber.handle(
        event(
          'access.invitation-accepted',
          {
            invitationId: 'i1',
            userId: 'olga',
            invitedByUserId: 'maria',
            name: 'Ольга Смирнова',
            roleTitle: 'Мастер',
          },
          { id: 'olga', name: 'Ольга', role: AuditActorRole.STAFF },
        ),
      );
      expect(accessService.staffNotificationReaders).toHaveBeenCalledWith(
        'loc',
        ['maria'],
      );
      expect(addressed(rows)).toEqual(
        ['irina', 'maria'].map((userId) => ({
          userId,
          data: {
            kind: StaffNotificationKind.INVITATION_ACCEPTED,
            name: 'Ольга Смирнова',
            roleTitle: 'Мастер',
          },
          link: {
            type: StaffNotificationLinkType.TEAM_MEMBER,
            locationId: 'loc',
            userId: 'olga',
          },
        })),
      );
    });

    it('an accepted brand invitation makes rows of the whole brand', async () => {
      const { subscriber, rows } = setup();
      await subscriber.handle(
        event(
          'access.invitation-accepted',
          {
            invitationId: 'i1',
            userId: 'new',
            invitedByUserId: null,
            name: 'Мария Иванова',
            roleTitle: null,
          },
          { id: 'new', name: 'Мария', role: AuditActorRole.STAFF },
          { locationId: null },
        ),
      );
      expect(rows.createRows.mock.calls[0][0]).toMatchObject({
        locationId: null,
      });
      expect(addressed(rows)).toEqual([
        expect.objectContaining({
          userId: 'irina',
          link: {
            type: StaffNotificationLinkType.TEAM_MEMBER,
            locationId: null,
            userId: 'new',
          },
        }),
      ]);
    });

    it('expiring certificates: who sees the certificates of the location', async () => {
      const { subscriber, rows } = setup();
      await subscriber.handle(
        event(
          'loyalty.certificates-expiring',
          {
            count: 2,
            balance: '150.00',
            currency: 'BYN',
            until: '2026-12-18',
          },
          SYSTEM,
        ),
      );
      expect(addressed(rows)).toEqual([
        {
          userId: 'irina',
          data: {
            kind: StaffNotificationKind.CERTIFICATES_EXPIRING,
            count: 2,
            balance: '150.00',
            currency: 'BYN',
            until: '2026-12-18',
          },
          link: {
            type: StaffNotificationLinkType.CERTIFICATES_EXPIRING,
            locationId: 'loc',
          },
        },
      ]);
    });

    it('expiring abonements: who sees the loyalty of the location', async () => {
      const { subscriber, rows } = setup();
      await subscriber.handle(
        event(
          'loyalty.abonements-expiring',
          { count: 3, visits: 7, until: '2026-12-18' },
          SYSTEM,
        ),
      );
      expect(addressed(rows)).toEqual([
        {
          userId: 'irina',
          data: {
            kind: StaffNotificationKind.ABONEMENTS_EXPIRING,
            count: 3,
            visits: 7,
            until: '2026-12-18',
          },
          link: {
            type: StaffNotificationLinkType.ABONEMENTS_EXPIRING,
            locationId: 'loc',
          },
        },
      ]);
    });

    it('a location notification without a location tells nobody', async () => {
      const { subscriber, rows } = setup();
      await subscriber.handle(
        event(
          'sms.balance-low',
          { smsLeft: 1, moneyLeft: null, daysLeft: 0 },
          SYSTEM,
          { locationId: null },
        ),
      );
      expect(rows.createRows).not.toHaveBeenCalled();
    });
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
