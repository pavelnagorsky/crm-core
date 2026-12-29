import { locationTerms } from '../../location/terms/rules/location-terms.rules.js';
import {
  BookingChannel,
  BookingStatus,
  Prisma,
  StaffKind,
} from '@prisma/client';
import { inTransaction } from '../../../shared/database/transactions/testing/test-database.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BookingClientTokenService } from '../../bookings/services/booking-client-token.service.js';
import { EmailTemplate } from '../../notifications/enums/email-template.enum.js';
import { HasEmailChannel } from '../../notifications/interfaces/has-email-channel.interface.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { BookingEmailService } from './booking-email.service.js';
import { SmsLocationService } from './sms-location.service.js';

const tx = {} as Prisma.TransactionClient;

function booking(overrides: Partial<NoticeBooking> = {}): NoticeBooking {
  return {
    id: 'b1',
    locationId: 'l1',
    version: 0,
    channel: BookingChannel.MANUAL,
    status: BookingStatus.CONFIRMED,
    startAt: new Date('2026-12-06T10:00:00Z'),
    endAt: new Date('2026-12-06T11:00:00Z'),
    createdAt: new Date('2026-12-04T10:00:00Z'),
    clientId: null,
    byAbonement: false,
    clientPhone: null,
    clientEmail: 'anna@example.com',
    clientFirstName: 'Анна',
    clientLastName: 'Петрова',
    notifyClient: true,
    cancellationReason: null,
    groupSessionId: null,
    fromWaitlist: false,
    createdByUserId: null,
    sessionCancelled: false,
    serviceTitle: 'Стрижка',
    staffNames: ['Ольга', 'Ольга'],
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
      {
        serviceTitle: 'Укладка',
        stage: 0,
        staffId: 's1',
        staffName: 'Ольга',
        staffKind: StaffKind.PERSON,
        people: 1,
        serviceDuration: 60,
        hourly: false,
        customPrice: new Prisma.Decimal('5.5'),
        chargedPrice: new Prisma.Decimal(10),
      },
    ],
    ...overrides,
  };
}

function setup() {
  const notifications = { enqueue: vi.fn() };
  const tokens = {
    generateClientToken: vi.fn().mockReturnValue('t1'),
    managementUrl: vi
      .fn()
      .mockReturnValue('https://klendo.by/booking/manage#token=t1'),
  };
  const locations = {
    profile: vi.fn().mockResolvedValue({
      timezone: 'Europe/Minsk',
      currency: 'BYN',
      terms: locationTerms({
        businessType: null,
        personTerm: null,
        resourceTerm: null,
      }),
    }),
  };
  const settings = {
    getBookingSettings: vi.fn().mockResolvedValue({
      clientChangesEnabled: true,
      clientChangeNoticeMinutes: 120,
    }),
  };
  const service = new BookingEmailService(
    notifications as unknown as NotificationsService,
    tokens as unknown as BookingClientTokenService,
    locations as unknown as SmsLocationService,
    settings as never,
  );
  const sent = () => {
    const [notification] = notifications.enqueue.mock.calls[0] as [
      HasEmailChannel,
    ];
    return { template: notification.emailTemplate, ...notification.toEmail() };
  };
  return { service, notifications, sent, settings };
}

describe('BookingEmailService', () => {
  it('a new booking: pending for a request, confirmed otherwise', async () => {
    const request = setup();
    await inTransaction(tx, () =>
      request.service.queueCreated(booking({ status: BookingStatus.PENDING })),
    );
    expect(request.sent().template).toBe(EmailTemplate.BOOKING_PENDING);

    const confirmed = setup();
    await inTransaction(tx, () => confirmed.service.queueCreated(booking()));
    const email = confirmed.sent();
    expect(email.template).toBe(EmailTemplate.BOOKING_CONFIRMED);
    expect(email.to).toBe('anna@example.com');
    expect(email.data).toMatchObject({
      serviceTitle: 'Стрижка, Укладка',
      performers: [{ label: 'Мастер', names: 'Ольга' }],
      timezone: 'Europe/Minsk',
      manageLink: 'https://klendo.by/booking/manage#token=t1',
    });
  });

  it('nothing without an address or for a closed booking', async () => {
    const noEmail = setup();
    await inTransaction(tx, () =>
      noEmail.service.queueCreated(booking({ clientEmail: null })),
    );
    await inTransaction(tx, () =>
      noEmail.service.queueStatus(booking({ clientEmail: null }), 'CONFIRMED'),
    );
    await inTransaction(tx, () =>
      noEmail.service.queueReviewRequest(booking({ clientEmail: null })),
    );
    expect(noEmail.notifications.enqueue).not.toHaveBeenCalled();

    const cancelled = setup();
    await inTransaction(tx, () =>
      cancelled.service.queueCreated(
        booking({ status: BookingStatus.CANCELLED }),
      ),
    );
    expect(cancelled.notifications.enqueue).not.toHaveBeenCalled();
  });

  it('a move shows the old time and the new price when it changed', async () => {
    const { service, sent } = setup();
    const previousStartAt = new Date('2026-12-05T10:00:00Z');
    await inTransaction(tx, () =>
      service.queueStatus(booking(), 'RESCHEDULED', {
        previousStartAt,
        previousServicesTotal: '40.00',
      }),
    );
    expect(sent().data).toMatchObject({
      status: 'RESCHEDULED',
      previousStartAt,
      priceChange: {
        price: MoneyUtils.formatCurrencyShort('45.50', 'BYN'),
        previousPrice: MoneyUtils.formatCurrencyShort('40.00', 'BYN'),
      },
      manageLink: 'https://klendo.by/booking/manage#token=t1',
    });
  });

  it('the same price is not mentioned', async () => {
    const { service, sent } = setup();
    await inTransaction(tx, () =>
      service.queueStatus(booking(), 'RESCHEDULED', {
        previousServicesTotal: '45.50',
      }),
    );
    expect(sent().data).toMatchObject({ priceChange: null });
  });

  it('a cancellation has the reason and no link', async () => {
    const { service, sent } = setup();
    await inTransaction(tx, () =>
      service.queueStatus(booking(), 'CANCELLED', {
        cancellationReason: 'Мастер заболел',
      }),
    );
    expect(sent().data).toMatchObject({
      cancellationReason: 'Мастер заболел',
      manageLink: null,
    });
  });

  it('a guest cancellation has its own text and no link', async () => {
    const { service, sent } = setup();
    await inTransaction(tx, () =>
      service.queueStatus(
        booking({ status: BookingStatus.CANCELLED }),
        'CANCELLED_BY_CLIENT',
      ),
    );
    expect(sent().data).toMatchObject({
      variant: 'CANCELLED_BY_CLIENT',
      manageLink: null,
      canChange: false,
    });
  });

  describe('moving and cancelling online', () => {
    afterEach(() => vi.useRealTimers());

    it.each([
      ['before the location deadline', '2026-12-06T07:59:00Z', true],
      ['at the location deadline', '2026-12-06T08:00:00Z', false],
    ])(
      'the button offers it %s, otherwise sends the guest to the salon',
      async (_case, now, canChange) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(now));
        const { service, sent } = setup();
        await inTransaction(tx, () => service.queueCreated(booking()));
        expect(sent().data).toMatchObject({ canChange });
      },
    );

    it('a move tells whether the guest can still change it', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
      const { service, sent, settings } = setup();
      settings.getBookingSettings.mockResolvedValue({
        clientChangesEnabled: false,
        clientChangeNoticeMinutes: 0,
      });
      await inTransaction(tx, () =>
        service.queueStatus(booking(), 'RESCHEDULED'),
      );
      expect(sent().data).toMatchObject({
        manageLink: 'https://klendo.by/booking/manage#token=t1',
        canChange: false,
      });
    });
  });

  it('the review request goes with the management link', async () => {
    const { service, sent } = setup();
    await inTransaction(tx, () =>
      service.queueReviewRequest(booking({ status: BookingStatus.COMPLETED })),
    );
    const email = sent();
    expect(email.template).toBe(EmailTemplate.REVIEW_REQUEST);
    expect(email.data).toMatchObject({
      manageLink: 'https://klendo.by/booking/manage#token=t1',
    });
  });
});
