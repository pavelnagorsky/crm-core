import {
  BookingStatus,
  StaffNotification,
  StaffNotificationKind,
  StaffNotificationScope,
  StaffNotificationTopic,
} from '@prisma/client';
import { StaffBookingNotification } from '../../notifications/messages/staff-booking.notification.js';
import { StaffLowStockNotification } from '../../notifications/messages/staff-low-stock.notification.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { StaffNoticeBooking } from '../interfaces/staff-notice-booking.interface.js';
import { StaffNotificationDeliveryService } from './staff-notification-delivery.service.js';

const NOW = new Date('2026-12-02T09:02:00Z');

const current: StaffNoticeBooking = {
  id: 'b1',
  locationId: 'loc',
  status: BookingStatus.CONFIRMED,
  deleted: false,
  startAt: new Date('2026-12-05T12:00:00Z'),
  endAt: new Date('2026-12-05T13:00:00Z'),
  clientFirstName: 'Анна',
  clientLastName: 'Козлова',
  items: [
    {
      staffId: 's-olga',
      staffName: 'Ольга',
      staffUserId: 'olga',
      serviceId: 'haircut',
      serviceTitle: 'Стрижка',
    },
  ],
};

function row(overrides: Partial<StaffNotification>): StaffNotification {
  return {
    id: 'n1',
    userId: 'olga',
    brandId: 'brand',
    locationId: 'loc',
    kind: null,
    sourceEventId: 'e1',
    byClient: false,
    bookingId: 'b1',
    reviewId: null,
    payload: {},
    link: {
      type: StaffNotificationLinkType.BOOKING,
      locationId: 'loc',
      bookingId: 'b1',
    },
    coalesce: false,
    baseline: null,
    deliverAt: NOW,
    deliveredAt: null,
    readAt: null,
    emailedAt: null,
    createdAt: NOW,
    ...overrides,
  };
}

function setup(found: StaffNotification) {
  const tx = {};
  const rows = {
    find: vi.fn().mockResolvedValue(found),
    transaction: vi.fn(async (work: (value: typeof tx) => unknown) => work(tx)),
    markDelivered: vi.fn().mockResolvedValue(true),
    consume: vi.fn().mockResolvedValue(true),
    discard: vi.fn(),
  };
  const settings = { find: vi.fn().mockResolvedValue(null) };
  const reader = { booking: vi.fn().mockResolvedValue(current) };
  const access = {
    bookingReadAccess: vi.fn().mockResolvedValue({
      all: true,
      manageSettings: false,
      inventory: true,
      locationCount: 2,
    }),
  };
  const users = {
    findAccessParticipants: vi
      .fn()
      .mockResolvedValue([
        { id: 'olga', email: 'olga@example.com', firstName: 'Ольга' },
      ]),
  };
  const locations = {
    findById: vi
      .fn()
      .mockResolvedValue({
        id: 'loc',
        name: 'Центр',
        timezone: 'Europe/Minsk',
      }),
  };
  const notifications = { enqueue: vi.fn() };
  const service = new StaffNotificationDeliveryService(
    rows as never,
    settings as never,
    reader as never,
    access as never,
    users as never,
    locations as never,
    notifications as never,
    { get: () => ({ domain: 'https://app.example.com' }) } as never,
  );
  return { service, rows, settings, access, notifications, tx };
}

describe('StaffNotificationDeliveryService', () => {
  it('a folded move is delivered as a change with the first start and the booking email', async () => {
    const { service, rows, notifications, tx } = setup(
      row({
        coalesce: true,
        baseline: {
          status: BookingStatus.CONFIRMED,
          startAt: '2026-12-05T10:00:00.000Z',
          endAt: '2026-12-05T11:00:00.000Z',
          staffUserIds: ['olga'],
          serviceIds: ['haircut'],
        },
      }),
    );
    await service.process('n1', NOW);
    expect(rows.markDelivered).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'n1' }),
      StaffNotificationKind.BOOKING_CHANGED,
      expect.objectContaining({
        kind: StaffNotificationKind.BOOKING_CHANGED,
        startAt: '2026-12-05T12:00:00.000Z',
        previousStartAt: '2026-12-05T10:00:00.000Z',
      }),
      true,
      NOW,
      tx,
    );
    const [email] = notifications.enqueue.mock.calls[0] as [
      StaffBookingNotification,
    ];
    expect(email).toBeInstanceOf(StaffBookingNotification);
    expect(email.toEmail().data).toMatchObject({
      variant: 'CHANGED',
      locationName: 'Центр',
      bookingUrl: 'https://app.example.com/app/locations/loc/bookings/b1',
    });
  });

  it('a folded change that added up to nothing is dropped', async () => {
    const { service, rows } = setup(
      row({
        coalesce: true,
        baseline: {
          status: BookingStatus.CONFIRMED,
          startAt: '2026-12-05T12:00:00.000Z',
          endAt: '2026-12-05T13:00:00.000Z',
          staffUserIds: ['olga'],
          serviceIds: ['haircut'],
        },
      }),
    );
    await service.process('n1', NOW);
    expect(rows.discard).toHaveBeenCalled();
    expect(rows.markDelivered).not.toHaveBeenCalled();
  });

  it('low stock with the bell off sends only the email', async () => {
    const { service, rows, settings, notifications } = setup(
      row({
        kind: StaffNotificationKind.LOW_STOCK,
        bookingId: null,
        payload: {
          kind: StaffNotificationKind.LOW_STOCK,
          products: [
            {
              name: 'Шампунь',
              unit: 'PIECE',
              quantityOnHand: '1.000',
              reorderLevel: '2.500',
            },
          ],
        },
        link: {
          type: StaffNotificationLinkType.INVENTORY_LOW_STOCK,
          locationId: 'loc',
        },
      }),
    );
    settings.find.mockResolvedValue({
      userId: 'olga',
      locationId: 'loc',
      scope: StaffNotificationScope.ALL,
      inApp: [],
      email: [StaffNotificationTopic.LOW_STOCK],
      updatedAt: NOW,
    });
    await service.process('n1', NOW);
    expect(rows.consume).toHaveBeenCalled();
    expect(rows.markDelivered).not.toHaveBeenCalled();
    const [email] = notifications.enqueue.mock.calls[0] as [
      StaffLowStockNotification,
    ];
    expect(email.toEmail().data).toMatchObject({
      variant: 'ONE',
      productName: 'Шампунь',
      stockUrl: 'https://app.example.com/app/locations/loc/inventory?stock=low',
    });
  });

  it('a broken SMS service is dropped for someone who lost location settings', async () => {
    const { service, rows } = setup(
      row({
        kind: StaffNotificationKind.SMS_SERVICE_FAILED,
        bookingId: null,
        payload: {
          kind: StaffNotificationKind.SMS_SERVICE_FAILED,
          smsProvider: 'ROCKET_SMS',
          smsError: 'NO_MONEY',
        },
        link: {
          type: StaffNotificationLinkType.SMS_CONNECTION,
          locationId: 'loc',
        },
      }),
    );
    await service.process('n1', NOW);
    expect(rows.discard).toHaveBeenCalled();
  });

  it('a postponed row waits for its own job', async () => {
    const { service, rows } = setup(
      row({ coalesce: true, deliverAt: new Date(NOW.getTime() + 60_000) }),
    );
    await service.process('n1', NOW);
    expect(rows.transaction).not.toHaveBeenCalled();
    expect(rows.discard).not.toHaveBeenCalled();
  });
});
