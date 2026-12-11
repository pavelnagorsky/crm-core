import { BookingChannel, BookingStatus, Prisma } from '@prisma/client';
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
    clientPhone: null,
    clientEmail: 'anna@example.com',
    clientFirstName: 'Анна',
    clientLastName: 'Петрова',
    notifyClient: true,
    cancellationReason: null,
    staffNames: ['Ольга', 'Ольга'],
    items: [
      {
        serviceTitle: 'Стрижка',
        staffName: 'Ольга',
        customPrice: null,
        chargedPrice: new Prisma.Decimal(40),
      },
      {
        serviceTitle: 'Укладка',
        staffName: 'Ольга',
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
    profile: vi
      .fn()
      .mockResolvedValue({ timezone: 'Europe/Minsk', currency: 'BYN' }),
  };
  const service = new BookingEmailService(
    notifications as unknown as NotificationsService,
    tokens as unknown as BookingClientTokenService,
    locations as unknown as SmsLocationService,
  );
  const sent = () => {
    const [notification, client] = notifications.enqueue.mock.calls[0] as [
      HasEmailChannel,
      Prisma.TransactionClient,
    ];
    expect(client).toBe(tx);
    return { template: notification.emailTemplate, ...notification.toEmail() };
  };
  return { service, notifications, sent };
}

describe('BookingEmailService', () => {
  it('a new booking: pending for a request, confirmed otherwise', async () => {
    const request = setup();
    await request.service.queueCreated(
      tx,
      booking({ status: BookingStatus.PENDING }),
    );
    expect(request.sent().template).toBe(EmailTemplate.BOOKING_PENDING);

    const confirmed = setup();
    await confirmed.service.queueCreated(tx, booking());
    const email = confirmed.sent();
    expect(email.template).toBe(EmailTemplate.BOOKING_CONFIRMED);
    expect(email.to).toBe('anna@example.com');
    expect(email.data).toMatchObject({
      serviceTitle: 'Стрижка, Укладка',
      staffName: 'Ольга',
      timezone: 'Europe/Minsk',
      manageLink: 'https://klendo.by/booking/manage#token=t1',
    });
  });

  it('nothing without an address or for a closed booking', async () => {
    const noEmail = setup();
    await noEmail.service.queueCreated(tx, booking({ clientEmail: null }));
    await noEmail.service.queueStatus(
      tx,
      booking({ clientEmail: null }),
      'CONFIRMED',
    );
    await noEmail.service.queueReviewRequest(
      tx,
      booking({ clientEmail: null }),
    );
    expect(noEmail.notifications.enqueue).not.toHaveBeenCalled();

    const cancelled = setup();
    await cancelled.service.queueCreated(
      tx,
      booking({ status: BookingStatus.CANCELLED }),
    );
    expect(cancelled.notifications.enqueue).not.toHaveBeenCalled();
  });

  it('a move shows the old time and the new price when it changed', async () => {
    const { service, sent } = setup();
    const previousStartAt = new Date('2026-12-05T10:00:00Z');
    await service.queueStatus(tx, booking(), 'RESCHEDULED', {
      previousStartAt,
      previousServicesTotal: '40.00',
    });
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
    await service.queueStatus(tx, booking(), 'RESCHEDULED', {
      previousServicesTotal: '45.50',
    });
    expect(sent().data).toMatchObject({ priceChange: null });
  });

  it('a cancellation has the reason and no link', async () => {
    const { service, sent } = setup();
    await service.queueStatus(tx, booking(), 'CANCELLED', {
      cancellationReason: 'Мастер заболел',
    });
    expect(sent().data).toMatchObject({
      cancellationReason: 'Мастер заболел',
      manageLink: null,
    });
  });

  it('the review request goes with the management link', async () => {
    const { service, sent } = setup();
    await service.queueReviewRequest(
      tx,
      booking({ status: BookingStatus.COMPLETED }),
    );
    const email = sent();
    expect(email.template).toBe(EmailTemplate.REVIEW_REQUEST);
    expect(email.data).toMatchObject({
      manageLink: 'https://klendo.by/booking/manage#token=t1',
    });
  });
});
