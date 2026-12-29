import { activeTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { inTransaction } from '../../../shared/database/transactions/testing/test-database.js';
import { RESOURCE_TERM_FORMS } from '../../location/terms/constants/term-forms.constants.js';
import {
  BookingStatus,
  StaffNotification,
  StaffNotificationKind,
  StaffNotificationScope,
  StaffNotificationTopic,
  StaffKind,
} from '@prisma/client';
import { StaffBookingNotification } from '../../notifications/messages/staff-booking.notification.js';
import { StaffCertificatesExpiringNotification } from '../../notifications/messages/staff-certificates-expiring.notification.js';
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
  viaBot: false,
  startAt: new Date('2026-12-05T12:00:00Z'),
  endAt: new Date('2026-12-05T13:00:00Z'),
  clientFirstName: 'Анна',
  clientLastName: 'Козлова',
  resourceTerm: RESOURCE_TERM_FORMS.TABLE,
  items: [
    {
      staffId: 's-olga',
      staffName: 'Ольга',
      staffKind: StaffKind.PERSON,
      staffUserId: 'olga',
      serviceId: 'haircut',
      serviceTitle: 'Стрижка',
      stage: 0,
      people: 1,
      serviceDuration: 60,
      hourly: false,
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
    baselineVersion: null,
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
    transaction: vi.fn(async (work: () => unknown) => inTransaction(tx, work)),
    markDelivered: vi.fn().mockResolvedValue(true),
    consume: vi.fn().mockResolvedValue(true),
    discard: vi.fn(),
  };
  const saved = { current: null as unknown };
  const settings = {
    findForTopic: vi.fn(
      async (userIds: string[]) =>
        new Map(saved.current ? [[userIds[0], saved.current]] : []),
    ),
  };
  const reader = { booking: vi.fn().mockResolvedValue(current) };
  const person = {
    bookings: 'ALL',
    manageBookings: true,
    manageSettings: false,
    inventory: true,
    loyalty: true,
    staffSchedule: false,
    manageTeam: false,
    owner: true,
    master: false,
    locationCount: 2,
  };
  const access = {
    staffNotificationAccess: vi.fn().mockResolvedValue(person),
    staffNotificationBrandAccess: vi.fn().mockResolvedValue(person),
  };
  const users = {
    findAccessParticipants: vi
      .fn()
      .mockResolvedValue([
        { id: 'olga', email: 'olga@example.com', firstName: 'Ольга' },
      ]),
  };
  const locations = {
    findById: vi.fn().mockResolvedValue({
      id: 'loc',
      name: 'Центр',
      timezone: 'Europe/Minsk',
    }),
    getTerms: vi.fn().mockResolvedValue({
      person: { nom: 'сотрудник' },
      resource: { nom: 'стол' },
    }),
  };
  const notifications = { enqueue: vi.fn() };
  const cards = {
    liveLinks: vi.fn().mockResolvedValue(new Map()),
    create: vi.fn().mockResolvedValue(1),
  };
  const places = {
    find: vi.fn().mockResolvedValue({ timezone: 'Europe/Minsk' }),
  };
  const service = new StaffNotificationDeliveryService(
    rows as never,
    settings as never,
    reader as never,
    access as never,
    users as never,
    locations as never,
    notifications as never,
    cards as never,
    places as never,
    { get: () => ({ domain: 'https://app.example.com' }) } as never,
  );
  return { service, rows, settings, saved, access, notifications, cards, tx };
}

describe('StaffNotificationDeliveryService', () => {
  it('a folded move is delivered as a change with the first start and the booking email', async () => {
    const { service, rows, notifications } = setup(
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
    const { service, rows, saved, notifications } = setup(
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
    saved.current = {
      userId: 'olga',
      locationId: 'loc',
      scope: StaffNotificationScope.ALL,
      inApp: [],
      email: [StaffNotificationTopic.LOW_STOCK],
      telegram: [],
      updatedAt: NOW,
    };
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

  describe('Telegram', () => {
    const requested = {
      kind: StaffNotificationKind.BOOKING_REQUESTED,
      byClient: true,
      payload: { kind: StaffNotificationKind.BOOKING_REQUESTED },
    };
    const only = (telegram: StaffNotificationTopic[]) => ({
      userId: 'olga',
      locationId: 'loc',
      scope: StaffNotificationScope.ALL,
      inApp: [],
      email: [],
      telegram,
    });

    it('«only Telegram»: one card in the transaction, no bell row and no email', async () => {
      const { service, rows, saved, notifications, cards, tx } = setup(
        row(requested),
      );
      saved.current = only([StaffNotificationTopic.REQUESTED]);
      cards.liveLinks.mockResolvedValue(
        new Map([['olga', { linkId: 'link', userId: 'olga' }]]),
      );
      let createdIn: unknown;
      cards.create.mockImplementation(async () => {
        createdIn = activeTransaction()?.client;
        return 1;
      });
      await service.process('n1', NOW);
      expect(rows.consume).toHaveBeenCalledWith(expect.anything());
      expect(rows.markDelivered).not.toHaveBeenCalled();
      expect(notifications.enqueue).not.toHaveBeenCalled();
      const [[draft]] = cards.create.mock.calls[0];
      expect(createdIn).toBe(tx);
      expect(draft).toMatchObject({
        linkId: 'link',
        dedupeKey: 'link:n1',
        bookingId: 'b1',
        silent: false,
        // No row in the bell: nothing to mark read by the link.
        payload: { notificationId: null },
      });
    });

    it('«only Telegram» without a connected one: nothing comes', async () => {
      const { service, rows, saved, cards } = setup(row(requested));
      saved.current = only([StaffNotificationTopic.REQUESTED]);
      await service.process('n1', NOW);
      expect(rows.discard).toHaveBeenCalled();
      expect(cards.create).not.toHaveBeenCalled();
    });

    it('a row taken by another worker sends no card', async () => {
      const { service, rows, cards } = setup(row(requested));
      cards.liveLinks.mockResolvedValue(
        new Map([['olga', { linkId: 'link', userId: 'olga' }]]),
      );
      rows.markDelivered.mockResolvedValue(false);
      await service.process('n1', NOW);
      expect(cards.create).not.toHaveBeenCalled();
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

  it('a brand row is delivered by access in the brand and the brand settings, bell only', async () => {
    const { service, rows, access, settings, notifications } = setup(
      row({
        locationId: null,
        bookingId: null,
        kind: StaffNotificationKind.SUBSCRIPTION_NOTICE,
        payload: {
          kind: StaffNotificationKind.SUBSCRIPTION_NOTICE,
          notice: 'TRIAL_ENDING',
          endsAt: null,
        },
        link: { type: StaffNotificationLinkType.BILLING },
      }),
    );
    await service.process('n1', NOW);
    expect(access.staffNotificationBrandAccess).toHaveBeenCalledWith(
      'olga',
      'brand',
    );
    expect(settings.findForTopic).toHaveBeenCalledWith(
      ['olga'],
      null,
      'brand',
      StaffNotificationTopic.SUBSCRIPTION,
    );
    expect(rows.markDelivered).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'n1' }),
      StaffNotificationKind.SUBSCRIPTION_NOTICE,
      expect.objectContaining({ notice: 'TRIAL_ENDING' }),
      false,
      NOW,
    );
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });

  it('a brand row is dropped for someone who is no longer an owner', async () => {
    const { service, rows, access } = setup(
      row({
        locationId: null,
        bookingId: null,
        kind: StaffNotificationKind.SUBSCRIPTION_NOTICE,
        payload: {
          kind: StaffNotificationKind.SUBSCRIPTION_NOTICE,
          notice: 'ACCESS_ENDED',
          endsAt: null,
        },
        link: { type: StaffNotificationLinkType.BILLING },
      }),
    );
    access.staffNotificationBrandAccess.mockResolvedValue({
      bookings: 'ALL',
      manageBookings: false,
      manageSettings: false,
      inventory: false,
      loyalty: false,
      staffSchedule: false,
      manageTeam: false,
      owner: false,
      master: false,
      locationCount: 1,
    });
    await service.process('n1', NOW);
    expect(rows.discard).toHaveBeenCalled();
  });

  it('expiring certificates send the email with the certificates of the brand', async () => {
    const { service, notifications } = setup(
      row({
        bookingId: null,
        kind: StaffNotificationKind.CERTIFICATES_EXPIRING,
        payload: {
          kind: StaffNotificationKind.CERTIFICATES_EXPIRING,
          count: 2,
          balance: '150',
          currency: 'BYN',
          until: '2026-12-18',
        },
        link: {
          type: StaffNotificationLinkType.CERTIFICATES_EXPIRING,
          locationId: 'loc',
        },
      }),
    );
    await service.process('n1', NOW);
    const [email] = notifications.enqueue.mock.calls[0] as [
      StaffCertificatesExpiringNotification,
    ];
    expect(email.toEmail().data).toMatchObject({
      variant: 'MANY',
      count: 2,
      untilLabel: '18 дек',
      certificatesUrl:
        'https://app.example.com/app/brands/brand/loyalty?status=EXPIRING',
    });
    expect(String(email.toEmail().data.balance).replace(/\s/g, ' ')).toBe(
      '150,00 BYN',
    );
  });

  describe('a client of the bot waits', () => {
    const waiting = (isReminder = false) =>
      row({
        bookingId: null,
        kind: StaffNotificationKind.CLIENT_WAITING,
        payload: {
          kind: StaffNotificationKind.CLIENT_WAITING,
          conversationId: 'conversation',
          clientName: 'Анна',
          messageText: 'Можно с собакой?',
          isReminder,
        },
        link: {
          type: StaffNotificationLinkType.CLIENT_DIALOG,
          locationId: 'loc',
          chatId: 'chat',
        },
      });
    const linked = new Map([['olga', { linkId: 'link', userId: 'olga' }]]);

    it('the bell, one email and the card of the question itself', async () => {
      const { service, cards, notifications, rows } = setup(waiting());
      cards.liveLinks.mockResolvedValue(linked);
      await service.process('n1', NOW);
      expect(rows.markDelivered).toHaveBeenCalled();
      expect(cards.create).toHaveBeenCalledWith([
        expect.objectContaining({
          kind: 'client-question',
          sourceId: 'conversation',
          dedupeKey: 'link:n1',
          payload: {},
        }),
      ]);
      const [email] = notifications.enqueue.mock.calls[0];
      expect(email.toEmail().data).toMatchObject({
        clientName: 'Анна',
        messageText: 'Можно с собакой?',
        dialogUrl:
          'https://app.example.com/app/locations/loc/client-dialogs?chat=chat',
      });
    });

    it('the reminder has no second email', async () => {
      const { service, cards, notifications } = setup(waiting(true));
      cards.liveLinks.mockResolvedValue(linked);
      await service.process('n1', NOW);
      expect(cards.create).toHaveBeenCalled();
      expect(notifications.enqueue).not.toHaveBeenCalled();
    });

    it('the owner nobody else answers for gets it with the topic off', async () => {
      const { service, cards, saved, rows, notifications } = setup(waiting());
      saved.current = { inApp: [], email: [], telegram: [] };
      cards.liveLinks.mockResolvedValue(linked);
      await service.process('n1', NOW);
      expect(rows.markDelivered).toHaveBeenCalled();
      expect(cards.create).toHaveBeenCalled();
      expect(notifications.enqueue).not.toHaveBeenCalled();
    });
  });
});
