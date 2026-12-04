import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { Test } from '@nestjs/testing';
import { BookingStatus, ClientNoticeType, Prisma } from '@prisma/client';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { clientNotificationsStub } from '../testing/client-notifications.stub.js';
import { DatabaseService } from '../../../database/database.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { ReviewRequestNotification } from '../../notifications/messages/review-request.notification.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { BookingsFacade } from '../bookings.facade.js';
import { booking } from '../testing/factories/booking.factory.js';
import {
  REVIEW_REQUEST_DELAY_MS,
  REVIEW_REQUEST_MAX_AGE_MS,
} from '../rules/booking-cron.rules.js';
import { BookingClientTokenService } from '../../../shared/booking-client-token/booking-client-token.service.js';
import { BookingCronService } from './booking-cron.service.js';
import { BookingEventsService } from './booking-events.service.js';

describe('BookingCronService.sendReviewRequests', () => {
  const db = { booking: { findMany: vi.fn(), updateMany: vi.fn() } };
  const locations = {
    acquireActiveOperationLock: vi.fn(),
    getLocalesByIds: vi.fn(),
  };
  const notifications = { enqueue: vi.fn() };
  const database = {
    ...db,
    $transaction: vi.fn(async (callback) => callback(db)),
  };
  const reviews = { findReviewedBookingIds: vi.fn() };
  const clientNotifications = clientNotificationsStub();
  const clientTokens = {
    generateClientToken: vi.fn().mockReturnValue('signed-token'),
    managementUrl: vi.fn(
      (token: string) => `https://app.example/manage#${token}`,
    ),
  };
  const completed = {
    id: 'b1',
    locationId: 'biz',
    clientEmail: 'a@example.com',
    clientFirstName: 'A',
    clientLastName: 'B',
    startAt: new Date('2026-09-24T10:00:00.000Z'),
    endAt: new Date('2026-09-24T11:00:00.000Z'),
    status: BookingStatus.COMPLETED,
    updatedAt: new Date('2026-09-24T11:05:00.000Z'),
    items: [
      { serviceTitle: 'Haircut', staffName: 'Anna' },
      { serviceTitle: 'Color', staffName: 'Anna' },
    ],
  };
  const reviewableLocation = {
    deletedAt: null,
    brand: { deletedAt: null },
    reviewsEnabled: true,
  };

  let service: BookingCronService;

  beforeEach(async () => {
    vi.clearAllMocks();
    locations.acquireActiveOperationLock.mockResolvedValue(true);
    locations.getLocalesByIds.mockResolvedValue(
      new Map([['biz', { timezone: 'Europe/Moscow' }]]),
    );
    reviews.findReviewedBookingIds.mockResolvedValue(new Set());
    db.booking.findMany.mockResolvedValue([completed]);
    db.booking.updateMany.mockResolvedValue({ count: 1 });
    const module = await Test.createTestingModule({
      providers: [
        BookingCronService,
        { provide: DatabaseService, useValue: database },
        { provide: BookingsFacade, useValue: { completeElapsed: vi.fn() } },
        { provide: NotificationsService, useValue: notifications },
        { provide: LocationService, useValue: locations },
        { provide: ReviewsFacade, useValue: reviews },
        { provide: BookingClientTokenService, useValue: clientTokens },
        { provide: BookingEventsService, useValue: {} },
        { provide: ClientNotificationsFacade, useValue: clientNotifications },
      ],
    }).compile();
    service = module.get(BookingCronService);
  });

  it('selects completed visits of review-enabled locations in the request window', async () => {
    await service.sendReviewRequests();
    const where = db.booking.findMany.mock.calls[0][0].where;
    const from = where.endAt.gt as Date;
    const to = where.endAt.lte as Date;
    expect(to.getTime() - from.getTime()).toBe(
      REVIEW_REQUEST_MAX_AGE_MS - REVIEW_REQUEST_DELAY_MS,
    );
    expect(where).toMatchObject({
      status: BookingStatus.COMPLETED,
      OR: [{ clientEmail: { not: null } }, { clientPhone: { not: null } }],
      reviewRequestSentAt: null,
      deletedAt: null,
      location: reviewableLocation,
    });
  });

  it('claims the booking and emails a management link once', async () => {
    await service.sendReviewRequests();
    expect(db.booking.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'b1',
        deletedAt: null,
        reviewRequestSentAt: null,
        updatedAt: completed.updatedAt,
        status: BookingStatus.COMPLETED,
        location: reviewableLocation,
      },
      data: { reviewRequestSentAt: expect.any(Date) },
    });
    expect(clientTokens.generateClientToken).toHaveBeenCalledWith('b1');
    expect(notifications.enqueue).toHaveBeenCalledTimes(1);
    const notification = notifications.enqueue.mock.calls[0][0];
    expect(notification).toBeInstanceOf(ReviewRequestNotification);
    expect(notification.toEmail()).toMatchObject({
      to: 'a@example.com',
      data: {
        serviceTitle: 'Haircut, Color',
        staffName: 'Anna',
        timezone: 'Europe/Moscow',
        manageLink: 'https://app.example/manage#signed-token',
      },
    });
  });

  it('queues the review request SMS with the email, in the claim transaction', async () => {
    await service.sendReviewRequests();
    expect(clientNotifications.queueReviewRequest).toHaveBeenCalledTimes(1);
    const [tx, smsBooking] =
      clientNotifications.queueReviewRequest.mock.calls[0];
    expect(tx).toBe(db);
    expect(smsBooking).toMatchObject({
      id: 'b1',
      locationId: 'biz',
      status: BookingStatus.COMPLETED,
      staffNames: ['Anna'],
    });
  });

  it('a client with a phone and no email gets only the SMS', async () => {
    db.booking.findMany.mockResolvedValue([
      { ...completed, clientEmail: null, clientPhone: '+375291112233' },
    ]);
    await service.sendReviewRequests();
    expect(db.booking.updateMany).toHaveBeenCalledTimes(1);
    expect(notifications.enqueue).not.toHaveBeenCalled();
    expect(clientTokens.generateClientToken).not.toHaveBeenCalled();
    expect(clientNotifications.queueReviewRequest).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ clientPhone: '+375291112233' }),
    );
  });

  it('a failed SMS rolls the claim back, so the next run retries', async () => {
    clientNotifications.queueReviewRequest.mockRejectedValueOnce(
      new Error('db down'),
    );
    await expect(service.sendReviewRequests()).resolves.toBeUndefined();
    expect(database.$transaction).toHaveBeenCalledTimes(1);
  });

  it('does not ask clients who already reviewed the visit', async () => {
    reviews.findReviewedBookingIds.mockResolvedValue(new Set(['b1']));
    await service.sendReviewRequests();
    expect(db.booking.updateMany).not.toHaveBeenCalled();
    expect(notifications.enqueue).not.toHaveBeenCalled();
    expect(clientNotifications.queueReviewRequest).not.toHaveBeenCalled();
  });

  it('does nothing when there are no candidates', async () => {
    db.booking.findMany.mockResolvedValue([]);
    await service.sendReviewRequests();
    expect(reviews.findReviewedBookingIds).not.toHaveBeenCalled();
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });

  it('sends nothing when another run claimed the booking first', async () => {
    db.booking.updateMany.mockResolvedValue({ count: 0 });
    await service.sendReviewRequests();
    expect(notifications.enqueue).not.toHaveBeenCalled();
    expect(clientNotifications.queueReviewRequest).not.toHaveBeenCalled();
  });

  it('rechecks the location state before sending', async () => {
    locations.acquireActiveOperationLock.mockResolvedValue(false);
    await service.sendReviewRequests();
    expect(db.booking.updateMany).not.toHaveBeenCalled();
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });

  it('skips locations missing from the active locale lookup', async () => {
    locations.getLocalesByIds.mockResolvedValue(new Map());
    await service.sendReviewRequests();
    expect(db.booking.updateMany).not.toHaveBeenCalled();
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });
});

describe('BookingCronService.sendClientNotices', () => {
  const now = new Date('2026-09-20T10:00:00.000Z');
  const db = { booking: { findMany: vi.fn(), updateMany: vi.fn() } };
  const database = {
    ...db,
    $transaction: vi.fn(async (callback) => callback(db)),
  };
  const locations = {
    acquireActiveOperationLock: vi.fn(),
    getBookingSettings: vi.fn(),
  };
  const notifications = { enqueue: vi.fn() };
  const clientNotifications = clientNotificationsStub();
  const created = { kind: 'created' };
  const moved = { kind: 'moved' };
  const events = {
    createdNotification: vi.fn(() => created),
    statusNotification: vi.fn(() => moved),
  };
  const pending = (overrides: Parameters<typeof booking>[0] = {}) =>
    booking({
      locationId: 'biz',
      clientEmail: 'a@example.com',
      startAt: new Date('2026-09-21T10:00:00.000Z'),
      updatedAt: new Date('2026-09-20T09:57:00.000Z'),
      clientNoticeAt: new Date('2026-09-20T09:59:00.000Z'),
      clientNoticeType: ClientNoticeType.CREATED,
      ...overrides,
    });

  let service: BookingCronService;

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    locations.acquireActiveOperationLock.mockResolvedValue(true);
    locations.getBookingSettings.mockResolvedValue({
      timezone: 'Europe/Minsk',
      currency: 'BYN',
    });
    clientNotifications.emailSettings.mockResolvedValue({
      staffCreated: true,
      staffRescheduled: true,
      staffCancelled: true,
    });
    db.booking.updateMany.mockResolvedValue({ count: 1 });
    const module = await Test.createTestingModule({
      providers: [
        BookingCronService,
        { provide: DatabaseService, useValue: database },
        { provide: BookingsFacade, useValue: {} },
        { provide: NotificationsService, useValue: notifications },
        { provide: LocationService, useValue: locations },
        { provide: ReviewsFacade, useValue: {} },
        { provide: BookingClientTokenService, useValue: {} },
        { provide: BookingEventsService, useValue: events },
        { provide: ClientNotificationsFacade, useValue: clientNotifications },
      ],
    }).compile();
    service = module.get(BookingCronService);
  });
  afterEach(() => vi.useRealTimers());

  it('sends a due creation email once and clears it without bumping the version', async () => {
    const due = pending();
    db.booking.findMany.mockResolvedValue([due]);

    await service.sendClientNotices();

    expect(db.booking.findMany.mock.calls[0][0].where.clientNoticeAt).toEqual({
      lte: now,
    });
    expect(db.booking.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: due.id,
        clientNoticeAt: due.clientNoticeAt,
        updatedAt: due.updatedAt,
      }),
      data: {
        clientNoticeAt: null,
        clientNoticeType: null,
        clientNoticeFromStartAt: null,
        clientNoticeFromTotal: null,
        updatedAt: due.updatedAt,
      },
    });
    expect(events.createdNotification).toHaveBeenCalledWith(
      due,
      'Europe/Minsk',
    );
    expect(events.statusNotification).not.toHaveBeenCalled();
    // Queued in the claim's transaction, the SMS too.
    expect(notifications.enqueue).toHaveBeenCalledExactlyOnceWith(created, db);
    expect(
      clientNotifications.queueStaffNotice,
    ).toHaveBeenCalledExactlyOnceWith(
      db,
      expect.objectContaining({ id: due.id, clientPhone: due.clientPhone }),
      'STAFF_CREATED',
    );
  });

  it('leaves the notice in place when the email cannot be queued', async () => {
    db.booking.findMany.mockResolvedValue([pending()]);
    notifications.enqueue.mockRejectedValueOnce(new Error('queue down'));

    await expect(service.sendClientNotices()).resolves.toBeUndefined();
    // The real transaction rolls back the cleared notice; the next run retries it.
    expect(database.$transaction).toHaveBeenCalledOnce();
  });

  it('sends a due move email with the start and the price before the series', async () => {
    const from = new Date('2026-09-21T08:00:00.000Z');
    const due = pending({
      clientNoticeType: ClientNoticeType.RESCHEDULED,
      clientNoticeFromStartAt: from,
      clientNoticeFromTotal: new Prisma.Decimal('51.00'),
    });
    db.booking.findMany.mockResolvedValue([due]);

    await service.sendClientNotices();

    expect(events.statusNotification).toHaveBeenCalledWith(
      due,
      'RESCHEDULED',
      {
        previousStartAt: from,
        previousServicesTotal: new Prisma.Decimal('51.00'),
      },
      expect.objectContaining({ timezone: 'Europe/Minsk' }),
    );
    expect(notifications.enqueue).toHaveBeenCalledExactlyOnceWith(moved, db);
    expect(clientNotifications.queueStaffNotice).toHaveBeenCalledWith(
      db,
      expect.anything(),
      'STAFF_RESCHEDULED',
    );
  });

  it('sends a due cancellation with the reason, by email and SMS', async () => {
    const due = pending({
      status: BookingStatus.CANCELLED,
      cancellationReason: 'Мастер заболел',
      clientNoticeType: ClientNoticeType.CANCELLED,
    });
    db.booking.findMany.mockResolvedValue([due]);

    await service.sendClientNotices();

    expect(events.statusNotification).toHaveBeenCalledWith(
      due,
      'CANCELLED',
      { cancellationReason: 'Мастер заболел' },
      expect.objectContaining({ timezone: 'Europe/Minsk' }),
    );
    expect(notifications.enqueue).toHaveBeenCalledExactlyOnceWith(moved, db);
    expect(clientNotifications.queueStaffNotice).toHaveBeenCalledWith(
      db,
      expect.anything(),
      'STAFF_CANCELLED',
    );
  });

  it('sends only the SMS when the client has no email', async () => {
    db.booking.findMany.mockResolvedValue([pending({ clientEmail: null })]);
    events.createdNotification.mockReturnValueOnce(null as never);

    await service.sendClientNotices();

    expect(notifications.enqueue).not.toHaveBeenCalled();
    expect(clientNotifications.queueStaffNotice).toHaveBeenCalledWith(
      db,
      expect.anything(),
      'STAFF_CREATED',
    );
  });

  it('skips the email when another worker already claimed it', async () => {
    db.booking.findMany.mockResolvedValue([pending()]);
    db.booking.updateMany.mockResolvedValue({ count: 0 });

    await service.sendClientNotices();

    expect(events.createdNotification).not.toHaveBeenCalled();
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });

  it.each([
    ['the booking was cancelled', { status: BookingStatus.CANCELLED }],
    ['the visit has started', { startAt: new Date('2026-09-20T09:30:00Z') }],
  ])('clears but does not send when %s', async (_case, overrides) => {
    db.booking.findMany.mockResolvedValue([pending(overrides)]);

    await service.sendClientNotices();

    expect(db.booking.updateMany).toHaveBeenCalledOnce();
    expect(events.createdNotification).not.toHaveBeenCalled();
    expect(notifications.enqueue).not.toHaveBeenCalled();
    expect(clientNotifications.queueStaffNotice).not.toHaveBeenCalled();
  });

  it('drops a move email once the location turned the setting off, the SMS still decides itself', async () => {
    db.booking.findMany.mockResolvedValue([
      pending({
        clientNoticeType: ClientNoticeType.RESCHEDULED,
        clientNoticeFromStartAt: new Date('2026-09-21T08:00:00.000Z'),
      }),
    ]);
    clientNotifications.emailSettings.mockResolvedValue({
      staffCreated: true,
      staffRescheduled: false,
      staffCancelled: true,
    });

    await service.sendClientNotices();

    expect(events.statusNotification).not.toHaveBeenCalled();
    expect(notifications.enqueue).not.toHaveBeenCalled();
    expect(clientNotifications.queueStaffNotice).toHaveBeenCalledWith(
      db,
      expect.anything(),
      'STAFF_RESCHEDULED',
    );
  });
});

describe('BookingCronService.purgeClickIds', () => {
  it('erases click ids older than 90 days and keeps their type', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 2 });
    const service = new BookingCronService(
      { bookingTrafficTouch: { updateMany } } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await expect(
      service.purgeClickIds(new Date('2026-11-20T04:00:00.000Z')),
    ).resolves.toBe(2);
    expect(updateMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        clickId: { not: null },
        createdAt: { lt: new Date('2026-08-22T04:00:00.000Z') },
      },
      data: { clickId: null },
    });
  });
});
