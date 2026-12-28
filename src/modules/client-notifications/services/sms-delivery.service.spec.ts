import { ConfigService } from '@nestjs/config';
import {
  BookingStatus,
  Prisma,
  SmsConnectionStatus,
  SmsMessage,
  SmsMessageKind,
  SmsMessageStatus,
  SmsProviderKind,
} from '@prisma/client';
import { SmsErrorCode } from '../../../shared/sms/enums/sms-error-code.enum.js';
import { SmsServiceError } from '../../../shared/sms/enums/sms-service-error.enum.js';
import { SmsGatewaySendStatus } from '../../../shared/sms/enums/sms-gateway-send-status.enum.js';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { SmsBookingReader } from './sms-booking-reader.service.js';
import { SmsDeliveryService } from './sms-delivery.service.js';
import { SmsFailureService } from './sms-failure.service.js';
import { SmsMailingReader } from './sms-mailing-reader.service.js';
import { SmsLocationService } from './sms-location.service.js';
import { SmsMessageService } from './sms-message.service.js';

const tx = {} as Prisma.TransactionClient;
const FUTURE = new Date(Date.now() + 86_400_000);

function message(overrides: Partial<SmsMessage> = {}): SmsMessage {
  return {
    id: 'm1',
    locationId: 'l1',
    bookingId: 'b1',
    accountId: null,
    clientId: null,
    phone: '+375291112233',
    clientName: 'Анна',
    kind: SmsMessageKind.REMINDER,
    reminderKey: 'k',
    text: 'Лотос: ждём вас 05.12 в 09:30',
    segments: 1,
    provider: SmsProviderKind.ROCKET_SMS,
    sender: 'Lotos',
    providerMessageId: null,
    status: SmsMessageStatus.QUEUED,
    errorCode: null,
    sendAt: new Date(),
    sentAt: null,
    finishedAt: null,
    attempts: 0,
    createdAt: new Date(),
    ...overrides,
  };
}

function setup({
  row = message(),
  enabled = true,
  connection = {
    status: SmsConnectionStatus.ACTIVE as SmsConnectionStatus,
    sender: 'Lotos' as string | null,
  },
  booking = {
    status: BookingStatus.CONFIRMED as BookingStatus,
    startAt: FUTURE,
  },
  sendResult = {
    status: SmsGatewaySendStatus.SENT,
    providerMessageId: 'p1',
    error: null as SmsErrorCode | null,
    detail: null,
  },
  reviewsEnabled = true,
  reviewed = false,
  takesMailings = true,
  futureBooking = false,
}: {
  row?: SmsMessage | null;
  enabled?: boolean;
  reviewsEnabled?: boolean;
  reviewed?: boolean;
  takesMailings?: boolean;
  futureBooking?: boolean;
  connection?: { status: SmsConnectionStatus; sender: string | null } | null;
  booking?: { status: BookingStatus; startAt: Date } | null;
  sendResult?: {
    status: SmsGatewaySendStatus;
    providerMessageId: string | null;
    error: SmsErrorCode | null;
    detail: string | null;
  };
} = {}) {
  const messages = {
    find: vi.fn().mockResolvedValue(row),
    startAttempt: vi.fn().mockResolvedValue(true),
    markSent: vi.fn(),
    finish: vi.fn().mockResolvedValue(true),
    discard: vi.fn(),
    markRetrying: vi.fn(),
    transaction: vi.fn(
      async (run: (client: Prisma.TransactionClient) => unknown) => run(tx),
    ),
  };
  const gateway = { send: vi.fn().mockResolvedValue(sendResult) };
  const connections = {
    active: vi.fn().mockResolvedValue(
      connection && {
        ...connection,
        gateway,
        provider: SmsProviderKind.ROCKET_SMS,
      },
    ),
    serviceFailed: vi.fn(),
    serviceWorks: vi.fn(),
  };
  const bookings = {
    find: vi
      .fn()
      .mockResolvedValue(booking && { id: 'b1', locationId: 'l1', ...booking }),
  };
  const locations = {
    reviewsEnabled: vi.fn().mockResolvedValue(reviewsEnabled),
  };
  const reviews = {
    findReviewedBookingIds: vi
      .fn()
      .mockResolvedValue(new Set(reviewed ? ['b1'] : [])),
  };
  const failures = { publish: vi.fn().mockResolvedValue(undefined) };
  const reach = { markReached: vi.fn(), markNotReached: vi.fn() };
  const mailings = {
    clientTakesMailings: vi.fn().mockResolvedValue(takesMailings),
    hasFutureBooking: vi.fn().mockResolvedValue(futureBooking),
  };
  const service = new SmsDeliveryService(
    messages as unknown as SmsMessageService,
    connections as unknown as SmsConnectionFacade,
    bookings as unknown as SmsBookingReader,
    locations as unknown as SmsLocationService,
    reviews as unknown as ReviewsFacade,
    failures as unknown as SmsFailureService,
    mailings as unknown as SmsMailingReader,
    reach as never,
    new ConfigService({
      notificationsConfig: { clientNotificationsEnabled: enabled },
    }),
  );
  return {
    reach,
    service,
    messages,
    gateway,
    connections,
    bookings,
    failures,
    mailings,
  };
}

const JOB = { lastAttempt: false };

describe('SmsDeliveryService', () => {
  it('sends and stores the service id', async () => {
    const { service, messages, gateway, connections } = setup();
    await service.process('m1', JOB);
    expect(gateway.send).toHaveBeenCalledWith({
      phone: '+375291112233',
      text: 'Лотос: ждём вас 05.12 в 09:30',
      sender: 'Lotos',
    });
    expect(messages.markSent).toHaveBeenCalledWith('m1', 'p1');
    expect(connections.serviceWorks).toHaveBeenCalledWith('l1');
  });

  it('a sent SMS about a booking says that the client is reached', async () => {
    const { service, reach } = setup();
    await service.process('m1', JOB);
    expect(reach.markReached).toHaveBeenCalledWith('b1');
  });

  it('ignores a finished message', async () => {
    const done = setup({ row: message({ status: SmsMessageStatus.SENT }) });
    await done.service.process('m1', JOB);
    expect(done.gateway.send).not.toHaveBeenCalled();
  });

  it('an interrupted attempt becomes UNKNOWN, never sent twice', async () => {
    const { service, messages, gateway } = setup({
      row: message({ attempts: 1 }),
    });
    await service.process('m1', JOB);
    expect(gateway.send).not.toHaveBeenCalled();
    expect(messages.finish).toHaveBeenCalledWith(
      'm1',
      SmsMessageStatus.UNKNOWN,
      null,
    );
  });

  it('retries after a network failure was recorded', async () => {
    const { service, gateway } = setup({
      row: message({ attempts: 1, errorCode: 'UNAVAILABLE' }),
    });
    await service.process('m1', JOB);
    expect(gateway.send).toHaveBeenCalled();
  });

  it('fails without an ACTIVE connection or a sender', async () => {
    const auth = setup({
      connection: { status: SmsConnectionStatus.AUTH_FAILED, sender: 'Lotos' },
    });
    await auth.service.process('m1', JOB);
    expect(auth.messages.finish).toHaveBeenCalledWith(
      'm1',
      SmsMessageStatus.FAILED,
      'AUTH_FAILED',
      tx,
    );
    const none = setup({ connection: null });
    await none.service.process('m1', JOB);
    expect(none.messages.finish).toHaveBeenCalledWith(
      'm1',
      SmsMessageStatus.FAILED,
      'AUTH_FAILED',
      tx,
    );
    const noSender = setup({
      connection: { status: SmsConnectionStatus.ACTIVE, sender: null },
    });
    await noSender.service.process('m1', JOB);
    expect(noSender.messages.finish).toHaveBeenCalledWith(
      'm1',
      SmsMessageStatus.FAILED,
      'NO_SENDER',
      tx,
    );
    // No channel is left for the client, whatever the reason.
    expect(auth.reach.markNotReached).toHaveBeenCalledWith('b1', tx);
    // A broken connection fails every queued message: staff are not told per message.
    expect(auth.failures.publish).not.toHaveBeenCalled();
    expect(noSender.failures.publish).not.toHaveBeenCalled();
    // Connected without a sender on purpose, or broken already: no new breakdown to tell.
    expect(auth.connections.serviceFailed).not.toHaveBeenCalled();
    expect(noSender.connections.serviceFailed).not.toHaveBeenCalled();
  });

  it('a review request that failed says nothing of a visit that is over', async () => {
    const { service, reach, messages } = setup({
      row: message({ kind: SmsMessageKind.REVIEW_REQUEST }),
      booking: {
        status: BookingStatus.COMPLETED,
        startAt: new Date(Date.now() - 1000),
      },
      connection: { status: SmsConnectionStatus.ACTIVE, sender: null },
    });
    await service.process('m1', JOB);
    expect(messages.finish).toHaveBeenCalled();
    expect(reach.markNotReached).not.toHaveBeenCalled();
  });

  it('deletes the message when the visit started, the booking is gone or changed state', async () => {
    for (const booking of [
      { status: BookingStatus.CONFIRMED, startAt: new Date(Date.now() - 1000) },
      null,
      { status: BookingStatus.CANCELLED, startAt: FUTURE },
    ]) {
      const { service, messages, gateway } = setup({ booking });
      await service.process('m1', JOB);
      expect(gateway.send).not.toHaveBeenCalled();
      expect(messages.discard).toHaveBeenCalledWith('m1');
      expect(messages.finish).not.toHaveBeenCalled();
    }
  });

  it('a reminder goes to a request too, an event SMS needs a confirmed booking', async () => {
    const reminder = setup({
      booking: { status: BookingStatus.PENDING, startAt: FUTURE },
    });
    await reminder.service.process('m1', JOB);
    expect(reminder.gateway.send).toHaveBeenCalled();

    const event = setup({
      row: message({ kind: SmsMessageKind.SELF_BOOKED }),
      booking: { status: BookingStatus.PENDING, startAt: FUTURE },
    });
    await event.service.process('m1', JOB);
    expect(event.gateway.send).not.toHaveBeenCalled();
    expect(event.messages.discard).toHaveBeenCalledWith('m1');
  });

  it('a review request goes after the visit while it is completed, reviews are on and there is no review', async () => {
    const PAST = new Date(Date.now() - 86_400_000);
    const row = message({
      kind: SmsMessageKind.REVIEW_REQUEST,
      reminderKey: null,
    });
    const completed = { status: BookingStatus.COMPLETED, startAt: PAST };

    const sent = setup({ row, booking: completed });
    await sent.service.process('m1', JOB);
    expect(sent.gateway.send).toHaveBeenCalled();

    for (const options of [
      { booking: { status: BookingStatus.CANCELLED, startAt: PAST } },
      { booking: null },
      { booking: completed, reviewsEnabled: false },
      { booking: completed, reviewed: true },
    ]) {
      const { service, messages, gateway } = setup({ row, ...options });
      await service.process('m1', JOB);
      expect(gateway.send).not.toHaveBeenCalled();
      expect(messages.discard).toHaveBeenCalledWith('m1');
    }
  });

  it('a cancel notice needs a cancelled booking', async () => {
    const { service, gateway } = setup({
      row: message({ kind: SmsMessageKind.STAFF_CANCELLED }),
      booking: { status: BookingStatus.CANCELLED, startAt: FUTURE },
    });
    await service.process('m1', JOB);
    expect(gateway.send).toHaveBeenCalled();
  });

  it('muted: logs the text and marks it sent without an id', async () => {
    const { service, messages, gateway } = setup({ enabled: false });
    await service.process('m1', JOB);
    expect(gateway.send).not.toHaveBeenCalled();
    expect(messages.markSent).toHaveBeenCalledWith('m1', null);
  });

  it.each([
    [SmsErrorCode.AUTH_FAILED, SmsServiceError.AUTH_FAILED],
    [SmsErrorCode.NO_MONEY, SmsServiceError.NO_MONEY],
    [SmsErrorCode.BLOCKED, SmsServiceError.BLOCKED],
    [SmsErrorCode.BAD_SENDER, SmsServiceError.BAD_SENDER],
  ])(
    'a refusal of the whole account (%s) fails the message and goes to the connection, not per message',
    async (error, serviceError) => {
      const { service, messages, connections, failures } = setup({
        sendResult: {
          status: SmsGatewaySendStatus.REJECTED,
          providerMessageId: null,
          error,
          detail: '-2',
        },
      });
      await service.process('m1', JOB);
      expect(connections.serviceFailed).toHaveBeenCalledWith(
        'l1',
        SmsProviderKind.ROCKET_SMS,
        serviceError,
      );
      expect(messages.finish).toHaveBeenCalledWith(
        'm1',
        SmsMessageStatus.FAILED,
        error,
        tx,
      );
      expect(failures.publish).not.toHaveBeenCalled();
    },
  );

  it('a refused number fails only the message: staff hear about this SMS', async () => {
    const { service, connections, failures } = setup({
      sendResult: {
        status: SmsGatewaySendStatus.REJECTED,
        providerMessageId: null,
        error: SmsErrorCode.BAD_PHONE,
        detail: '-5',
      },
    });
    await service.process('m1', JOB);
    expect(connections.serviceFailed).not.toHaveBeenCalled();
    expect(failures.publish).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ id: 'm1' }),
    );
  });

  it('UNKNOWN is final', async () => {
    const { service, messages } = setup({
      sendResult: {
        status: SmsGatewaySendStatus.UNKNOWN,
        providerMessageId: null,
        error: null,
        detail: 'timeout',
      },
    });
    await expect(service.process('m1', JOB)).resolves.toBeUndefined();
    expect(messages.finish).toHaveBeenCalledWith(
      'm1',
      SmsMessageStatus.UNKNOWN,
      null,
    );
  });

  it('RETRY throws for pg-boss, the last attempt fails the message', async () => {
    const result = {
      status: SmsGatewaySendStatus.RETRY,
      providerMessageId: null,
      error: SmsErrorCode.UNAVAILABLE,
      detail: 'ECONNREFUSED',
    };
    const first = setup({ sendResult: result });
    await expect(first.service.process('m1', JOB)).rejects.toThrow();
    expect(first.messages.markRetrying).toHaveBeenCalledWith('m1');

    const last = setup({ sendResult: result });
    await last.service.process('m1', { lastAttempt: true });
    expect(last.messages.finish).toHaveBeenCalledWith(
      'm1',
      SmsMessageStatus.FAILED,
      'UNAVAILABLE',
      tx,
    );
    expect(last.connections.serviceFailed).not.toHaveBeenCalled();
  });

  it('an abandoned job: UNKNOWN after a started attempt, FAILED before', async () => {
    const started = setup({ row: message({ attempts: 1 }) });
    await started.service.abandon('m1');
    expect(started.messages.finish).toHaveBeenCalledWith(
      'm1',
      SmsMessageStatus.UNKNOWN,
      null,
    );
    const fresh = setup();
    await fresh.service.abandon('m1');
    expect(fresh.messages.finish).toHaveBeenCalledWith(
      'm1',
      SmsMessageStatus.FAILED,
      'UNAVAILABLE',
      tx,
    );
  });

  describe('mailing messages (docs/mailings-api.md, section 0.2)', () => {
    const mailing = (kind: SmsMessageKind, clientId: string | null = 'c1') =>
      message({ kind, bookingId: null, reminderKey: null, clientId });

    it('a scenario message goes to a client who takes mailings and has no future booking', async () => {
      const { service, gateway, mailings } = setup({
        row: mailing(SmsMessageKind.MAILING_REPEAT),
      });
      await service.process('m1', JOB);
      expect(mailings.clientTakesMailings).toHaveBeenCalledWith('c1');
      expect(mailings.hasFutureBooking).toHaveBeenCalledWith(
        'c1',
        expect.any(Date),
      );
      expect(gateway.send).toHaveBeenCalled();
    });

    it('a scenario message is dropped when the client booked by now', async () => {
      for (const kind of [
        SmsMessageKind.MAILING_REPEAT,
        SmsMessageKind.MAILING_LAPSED,
        SmsMessageKind.MAILING_BIRTHDAY,
      ]) {
        const { service, gateway, messages } = setup({
          row: mailing(kind),
          futureBooking: true,
        });
        await service.process('m1', JOB);
        expect(messages.discard).toHaveBeenCalledWith('m1');
        expect(gateway.send).not.toHaveBeenCalled();
      }
    });

    it('a one-off mailing ignores future bookings: it had its own filter', async () => {
      const { service, gateway, mailings } = setup({
        row: mailing(SmsMessageKind.MAILING_CAMPAIGN),
        futureBooking: true,
      });
      await service.process('m1', JOB);
      expect(mailings.hasFutureBooking).not.toHaveBeenCalled();
      expect(gateway.send).toHaveBeenCalled();
    });

    it('any mailing is dropped after an opt-out or a ban, or when the client is gone', async () => {
      const optedOut = setup({
        row: mailing(SmsMessageKind.MAILING_CAMPAIGN),
        takesMailings: false,
      });
      await optedOut.service.process('m1', JOB);
      expect(optedOut.messages.discard).toHaveBeenCalledWith('m1');
      expect(optedOut.gateway.send).not.toHaveBeenCalled();

      const deleted = setup({
        row: mailing(SmsMessageKind.MAILING_LAPSED, null),
      });
      await deleted.service.process('m1', JOB);
      expect(deleted.messages.discard).toHaveBeenCalledWith('m1');
      expect(deleted.mailings.clientTakesMailings).not.toHaveBeenCalled();
    });

    it('a mailing test to staff always goes', async () => {
      const { service, gateway, mailings } = setup({
        row: mailing(SmsMessageKind.MAILING_TEST, null),
        takesMailings: false,
      });
      await service.process('m1', JOB);
      expect(mailings.clientTakesMailings).not.toHaveBeenCalled();
      expect(gateway.send).toHaveBeenCalled();
    });
  });
});
