import {
  BookingStatus,
  Prisma,
  SmsConnectionStatus,
  SmsMessageKind,
  SmsProviderKind,
} from '@prisma/client';
import { inTransaction } from '../../../shared/database/transactions/testing/test-database.js';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import { SmsBooking } from '../interfaces/sms-booking.interface.js';
import { defaultClientNotifications } from '../rules/client-notification-defaults.rules.js';
import { BookingShortLinkService } from './booking-short-link.service.js';
import { BookingSmsService } from './booking-sms.service.js';
import { ClientNotificationSettingsService } from './client-notification-settings.service.js';
import { SmsLocationService } from './sms-location.service.js';
import { SmsMessageService } from './sms-message.service.js';
import { SmsOutboxService } from './sms-outbox.service.js';
import { SmsReadyConnectionService } from './sms-ready-connection.service.js';

const MINSK = 'Europe/Minsk';
const minsk = (local: string) => new Date(`${local}+03:00`);
const tx = {} as Prisma.TransactionClient;

function booking(overrides: Partial<SmsBooking> = {}): SmsBooking {
  return {
    id: 'b1',
    locationId: 'l1',
    status: BookingStatus.CONFIRMED,
    startAt: minsk('2026-12-05T15:00'),
    createdAt: minsk('2026-12-01T10:00'),
    clientId: 'c1',
    clientPhone: '+375291112233',
    clientFirstName: 'Анна',
    clientLastName: 'Петрова',
    staffNames: ['Ольга'],
    serviceTitle: 'Хатха-йога',
    cancellationReason: null,
    ...overrides,
  };
}

function setup({
  row = {
    ...defaultClientNotifications('l1'),
    smsSelfBooked: true,
    smsStaffCancelled: true,
  },
  connection = {
    status: SmsConnectionStatus.ACTIVE,
    sender: 'Lotos' as string | null,
  } as {
    status: SmsConnectionStatus;
    sender: string | null;
  } | null,
} = {}) {
  const settings = { get: vi.fn().mockResolvedValue(row) };
  const connections = {
    active: vi.fn().mockResolvedValue(
      connection && {
        ...connection,
        provider: SmsProviderKind.ROCKET_SMS,
        gateway: {},
      },
    ),
  };
  const locations = {
    profile: vi.fn().mockResolvedValue({
      timezone: MINSK,
      salon: 'Лотос',
      address: '',
      locationPhone: '',
    }),
  };
  const messages = {
    transaction: vi.fn(
      async (run: (client: Prisma.TransactionClient) => unknown) => run(tx),
    ),
    deleteWaitingEvents: vi.fn(),
    recentByBookings: vi.fn(),
    latestOfKind: vi.fn(),
    isProblem: SmsMessageService.prototype.isProblem,
  };
  const outbox = { enqueue: vi.fn() };
  const shortLinks = {
    url: vi.fn().mockResolvedValue('klendo.by/v/Ab3dE7k'),
    absoluteUrl: vi.fn().mockResolvedValue('https://klendo.by/v/Ab3dE7k'),
    resolve: vi.fn().mockResolvedValue('b1'),
  };
  const service = new BookingSmsService(
    settings as unknown as ClientNotificationSettingsService,
    new SmsReadyConnectionService(
      connections as unknown as SmsConnectionFacade,
    ),
    locations as unknown as SmsLocationService,
    messages as unknown as SmsMessageService,
    outbox as unknown as SmsOutboxService,
    shortLinks as unknown as BookingShortLinkService,
  );
  return { service, outbox, messages, shortLinks, connections, locations };
}

describe('BookingSmsService', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('queues the event SMS now in the day, with the rendered text', async () => {
    vi.setSystemTime(minsk('2026-12-02T12:00'));
    const { service, outbox, messages, shortLinks } = setup();
    await inTransaction(tx, () =>
      service.queueEvent(booking(), SmsMessageKind.SELF_BOOKED),
    );
    expect(messages.deleteWaitingEvents).toHaveBeenCalledWith('b1');
    // The default text carries the booking link.
    expect(shortLinks.url).toHaveBeenCalledWith('b1');
    expect(outbox.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: SmsMessageKind.SELF_BOOKED,
        text: expect.stringMatching(
          /^Лотос: вы записаны на 05\.12 в 15:00 \S+$/,
        ),
        clientName: 'Анна Петрова',
        sendAt: minsk('2026-12-02T12:00'),
        sender: 'Lotos',
        reminderKey: null,
      }),
    );
  });

  it('at night waits for 9:00', async () => {
    vi.setSystemTime(minsk('2026-12-02T23:10'));
    const { service, outbox } = setup();
    await inTransaction(tx, () =>
      service.queueEvent(booking(), SmsMessageKind.SELF_BOOKED),
    );
    expect(outbox.enqueue.mock.calls[0][0].sendAt).toEqual(
      minsk('2026-12-03T09:00'),
    );
  });

  it('a night message for a visit before 9:00 is not sent', async () => {
    vi.setSystemTime(minsk('2026-12-02T23:10'));
    const { service, outbox } = setup();
    await inTransaction(tx, () =>
      service.queueEvent(
        booking({ startAt: minsk('2026-12-03T08:30') }),
        SmsMessageKind.SELF_BOOKED,
      ),
    );
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it('nothing for a request, without a phone, switched off or without a sender', async () => {
    vi.setSystemTime(minsk('2026-12-02T12:00'));
    const cases = [
      { ...setup(), b: booking({ status: BookingStatus.PENDING }) },
      { ...setup(), b: booking({ clientPhone: null }) },
      { ...setup({ row: defaultClientNotifications('l1') }), b: booking() },
      {
        ...setup({
          connection: { status: SmsConnectionStatus.ACTIVE, sender: null },
        }),
        b: booking(),
      },
      {
        ...setup({
          connection: {
            status: SmsConnectionStatus.AUTH_FAILED,
            sender: 'Lotos',
          },
        }),
        b: booking(),
      },
      { ...setup({ connection: null }), b: booking() },
    ];
    for (const { service, outbox, b } of cases) {
      await inTransaction(tx, () =>
        service.queueEvent(b, SmsMessageKind.SELF_BOOKED),
      );
      expect(outbox.enqueue).not.toHaveBeenCalled();
    }
  });

  it('a staff cancel needs a cancelled booking', async () => {
    vi.setSystemTime(minsk('2026-12-02T12:00'));
    const confirmed = setup();
    await inTransaction(tx, () =>
      confirmed.service.queueEvent(booking(), SmsMessageKind.STAFF_CANCELLED),
    );
    expect(confirmed.outbox.enqueue).not.toHaveBeenCalled();
    const cancelled = setup();
    await inTransaction(tx, () =>
      cancelled.service.queueEvent(
        booking({ status: BookingStatus.CANCELLED }),
        SmsMessageKind.STAFF_CANCELLED,
      ),
    );
    expect(cancelled.outbox.enqueue.mock.calls[0][0].text).toBe(
      'Лотос: запись на 05.12 в 15:00 отменена',
    );
  });

  it('a staff notice sent late at night still waits for 9:00', async () => {
    vi.setSystemTime(minsk('2026-12-02T21:01'));
    const { service, outbox } = setup({
      row: {
        ...defaultClientNotifications('l1'),
        smsStaffCreated: true,
        textStaffCreated: '{salon}, {staff}: {time}',
      },
    });
    await inTransaction(tx, () =>
      service.queueEvent(booking(), SmsMessageKind.STAFF_CREATED),
    );
    expect(outbox.enqueue.mock.calls[0][0]).toMatchObject({
      sendAt: minsk('2026-12-03T09:00'),
      text: 'Лотос, Ольга: 15:00',
    });
  });

  it('renders {link} with the short link of the booking, in the same transaction', async () => {
    vi.setSystemTime(minsk('2026-12-02T12:00'));
    const { service, outbox, shortLinks } = setup({
      row: {
        ...defaultClientNotifications('l1'),
        smsSelfBooked: true,
        textSelfBooked: '{salon}: {date} {link}',
      },
    });
    await inTransaction(tx, () =>
      service.queueEvent(booking(), SmsMessageKind.SELF_BOOKED),
    );
    expect(shortLinks.url).toHaveBeenCalledWith('b1');
    expect(outbox.enqueue.mock.calls[0][0].text).toBe(
      'Лотос: 05.12 klendo.by/v/Ab3dE7k',
    );
  });

  describe('queueReviewRequest', () => {
    const done = () =>
      booking({
        status: BookingStatus.COMPLETED,
        startAt: minsk('2026-12-02T10:00'),
      });
    const reviewRow = {
      ...defaultClientNotifications('l1'),
      smsReviewRequest: true,
    };

    it('queues the default text with the short link, after the visit', async () => {
      vi.setSystemTime(minsk('2026-12-02T14:00'));
      const { service, outbox, messages, shortLinks } = setup({
        row: reviewRow,
      });
      await inTransaction(tx, () => service.queueReviewRequest(done()));
      expect(shortLinks.url).toHaveBeenCalledWith('b1');
      // Waiting event SMS of the booking are left alone.
      expect(messages.deleteWaitingEvents).not.toHaveBeenCalled();
      expect(outbox.enqueue).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: SmsMessageKind.REVIEW_REQUEST,
          bookingId: 'b1',
          text: 'Лотос: спасибо за визит! Оцените его: klendo.by/v/Ab3dE7k',
          sendAt: minsk('2026-12-02T14:00'),
          reminderKey: null,
        }),
      );
    });

    it('at night waits for 9:00', async () => {
      vi.setSystemTime(minsk('2026-12-02T22:00'));
      const { service, outbox } = setup({ row: reviewRow });
      await inTransaction(tx, () => service.queueReviewRequest(done()));
      expect(outbox.enqueue.mock.calls[0][0].sendAt).toEqual(
        minsk('2026-12-03T09:00'),
      );
    });

    it('uses the saved text', async () => {
      vi.setSystemTime(minsk('2026-12-02T14:00'));
      const { service, outbox, shortLinks } = setup({
        row: {
          ...reviewRow,
          textReviewRequest: '{clientName}, оцените {salon}',
        },
      });
      await inTransaction(tx, () => service.queueReviewRequest(done()));
      expect(shortLinks.url).not.toHaveBeenCalled();
      expect(outbox.enqueue.mock.calls[0][0].text).toBe('Анна, оцените Лотос');
    });

    it('nothing when switched off, without a phone, not completed or without a sender', async () => {
      vi.setSystemTime(minsk('2026-12-02T14:00'));
      const cases = [
        { ...setup(), b: done() },
        { ...setup({ row: reviewRow }), b: { ...done(), clientPhone: ' ' } },
        {
          ...setup({ row: reviewRow }),
          b: { ...done(), status: BookingStatus.CONFIRMED },
        },
        {
          ...setup({
            row: reviewRow,
            connection: { status: SmsConnectionStatus.ACTIVE, sender: null },
          }),
          b: done(),
        },
        { ...setup({ row: reviewRow, connection: null }), b: done() },
      ];
      for (const { service, outbox, b } of cases) {
        await inTransaction(tx, () => service.queueReviewRequest(b));
        expect(outbox.enqueue).not.toHaveBeenCalled();
      }
    });
  });
});
