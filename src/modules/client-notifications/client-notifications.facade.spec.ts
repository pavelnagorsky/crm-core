import {
  BookingStatus,
  Prisma,
  SmsConnectionStatus,
  SmsMessage,
  SmsMessageKind,
  SmsMessageStatus,
  SmsProviderKind,
} from '@prisma/client';
import { SmsConnectionFacade } from '../sms-connection/sms-connection.facade.js';
import { ClientNotificationsFacade } from './client-notifications.facade.js';
import { SmsBooking } from './interfaces/sms-booking.interface.js';
import { defaultClientNotifications } from './rules/client-notification-defaults.rules.js';
import { BookingShortLinkService } from './services/booking-short-link.service.js';
import { ClientNotificationSettingsService } from './services/client-notification-settings.service.js';
import { SmsLocationService } from './services/sms-location.service.js';
import { SmsMessageService } from './services/sms-message.service.js';
import { SmsOutboxService } from './services/sms-outbox.service.js';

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
    clientPhone: '+375291112233',
    clientFirstName: 'Анна',
    clientLastName: 'Петрова',
    staffNames: ['Ольга'],
    ...overrides,
  };
}

function setup({
  row = { ...defaultClientNotifications('l1'), smsSelfBooked: true, smsStaffCancelled: true },
  connection = { status: SmsConnectionStatus.ACTIVE, sender: 'Lotos' as string | null } as {
    status: SmsConnectionStatus;
    sender: string | null;
  } | null,
} = {}) {
  const settings = { get: vi.fn().mockResolvedValue(row) };
  const connections = {
    active: vi.fn().mockResolvedValue(
      connection && { ...connection, provider: SmsProviderKind.ROCKET_SMS, gateway: {} },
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
    transaction: vi.fn(async (run: (client: Prisma.TransactionClient) => unknown) => run(tx)),
    existsForAccount: vi.fn().mockResolvedValue(false),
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
  const facade = new ClientNotificationsFacade(
    settings as unknown as ClientNotificationSettingsService,
    connections as unknown as SmsConnectionFacade,
    locations as unknown as SmsLocationService,
    messages as unknown as SmsMessageService,
    outbox as unknown as SmsOutboxService,
    shortLinks as unknown as BookingShortLinkService,
  );
  return { facade, outbox, messages, shortLinks, connections, locations };
}

describe('ClientNotificationsFacade', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('queues the event SMS now in the day, with the rendered text', async () => {
    vi.setSystemTime(minsk('2026-12-02T12:00'));
    const { facade, outbox, messages, shortLinks } = setup();
    await facade.queueSelfEvent(tx, booking(), SmsMessageKind.SELF_BOOKED);
    expect(messages.deleteWaitingEvents).toHaveBeenCalledWith('b1', tx);
    // No {link} in the text: no code is created.
    expect(shortLinks.url).not.toHaveBeenCalled();
    expect(outbox.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: SmsMessageKind.SELF_BOOKED,
        text: 'Лотос: вы записаны на 05.12 в 15:00',
        clientName: 'Анна Петрова',
        sendAt: minsk('2026-12-02T12:00'),
        sender: 'Lotos',
        reminderKey: null,
      }),
      tx,
    );
  });

  it('at night waits for 9:00', async () => {
    vi.setSystemTime(minsk('2026-12-02T23:10'));
    const { facade, outbox } = setup();
    await facade.queueSelfEvent(tx, booking(), SmsMessageKind.SELF_BOOKED);
    expect(outbox.enqueue.mock.calls[0][0].sendAt).toEqual(
      minsk('2026-12-03T09:00'),
    );
  });

  it('a night message for a visit before 9:00 is not sent', async () => {
    vi.setSystemTime(minsk('2026-12-02T23:10'));
    const { facade, outbox } = setup();
    await facade.queueSelfEvent(
      tx,
      booking({ startAt: minsk('2026-12-03T08:30') }),
      SmsMessageKind.SELF_BOOKED,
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
        ...setup({ connection: { status: SmsConnectionStatus.ACTIVE, sender: null } }),
        b: booking(),
      },
      {
        ...setup({ connection: { status: SmsConnectionStatus.AUTH_FAILED, sender: 'Lotos' } }),
        b: booking(),
      },
      { ...setup({ connection: null }), b: booking() },
    ];
    for (const { facade, outbox, b } of cases) {
      await facade.queueSelfEvent(tx, b, SmsMessageKind.SELF_BOOKED);
      expect(outbox.enqueue).not.toHaveBeenCalled();
    }
  });

  it('a staff cancel needs a cancelled booking', async () => {
    vi.setSystemTime(minsk('2026-12-02T12:00'));
    const confirmed = setup();
    await confirmed.facade.queueStaffNotice(tx, booking(), SmsMessageKind.STAFF_CANCELLED);
    expect(confirmed.outbox.enqueue).not.toHaveBeenCalled();
    const cancelled = setup();
    await cancelled.facade.queueStaffNotice(
      tx,
      booking({ status: BookingStatus.CANCELLED }),
      SmsMessageKind.STAFF_CANCELLED,
    );
    expect(cancelled.outbox.enqueue.mock.calls[0][0].text).toBe(
      'Лотос: запись на 05.12 в 15:00 отменена',
    );
  });

  it('a staff notice sent late at night still waits for 9:00', async () => {
    vi.setSystemTime(minsk('2026-12-02T21:01'));
    const { facade, outbox } = setup({
      row: { ...defaultClientNotifications('l1'), smsStaffCreated: true, textStaffCreated: '{salon}, {staff}: {time}' },
    });
    await facade.queueStaffNotice(tx, booking(), SmsMessageKind.STAFF_CREATED);
    expect(outbox.enqueue.mock.calls[0][0]).toMatchObject({
      sendAt: minsk('2026-12-03T09:00'),
      text: 'Лотос, Ольга: 15:00',
    });
  });

  it('renders {link} with the short link of the booking, in the same transaction', async () => {
    vi.setSystemTime(minsk('2026-12-02T12:00'));
    const { facade, outbox, shortLinks } = setup({
      row: {
        ...defaultClientNotifications('l1'),
        smsSelfBooked: true,
        textSelfBooked: '{salon}: {date} {link}',
      },
    });
    await facade.queueSelfEvent(tx, booking(), SmsMessageKind.SELF_BOOKED);
    expect(shortLinks.url).toHaveBeenCalledWith('b1', tx);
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
      const { facade, outbox, messages, shortLinks } = setup({ row: reviewRow });
      await facade.queueReviewRequest(tx, done());
      expect(shortLinks.url).toHaveBeenCalledWith('b1', tx);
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
        tx,
      );
    });

    it('at night waits for 9:00', async () => {
      vi.setSystemTime(minsk('2026-12-02T22:00'));
      const { facade, outbox } = setup({ row: reviewRow });
      await facade.queueReviewRequest(tx, done());
      expect(outbox.enqueue.mock.calls[0][0].sendAt).toEqual(
        minsk('2026-12-03T09:00'),
      );
    });

    it('uses the saved text', async () => {
      vi.setSystemTime(minsk('2026-12-02T14:00'));
      const { facade, outbox, shortLinks } = setup({
        row: { ...reviewRow, textReviewRequest: '{clientName}, оцените {salon}' },
      });
      await facade.queueReviewRequest(tx, done());
      expect(shortLinks.url).not.toHaveBeenCalled();
      expect(outbox.enqueue.mock.calls[0][0].text).toBe('Анна, оцените Лотос');
    });

    it('nothing when switched off, without a phone, not completed or without a sender', async () => {
      vi.setSystemTime(minsk('2026-12-02T14:00'));
      const cases = [
        { ...setup(), b: done() },
        { ...setup({ row: reviewRow }), b: { ...done(), clientPhone: ' ' } },
        { ...setup({ row: reviewRow }), b: { ...done(), status: BookingStatus.CONFIRMED } },
        {
          ...setup({
            row: reviewRow,
            connection: { status: SmsConnectionStatus.ACTIVE, sender: null },
          }),
          b: done(),
        },
        { ...setup({ row: reviewRow, connection: null }), b: done() },
      ];
      for (const { facade, outbox, b } of cases) {
        await facade.queueReviewRequest(tx, b);
        expect(outbox.enqueue).not.toHaveBeenCalled();
      }
    });
  });

  it('latestReviewRequestSms reads the newest review request SMS', async () => {
    const { facade, messages } = setup();
    const row = { id: 'm1' } as SmsMessage;
    messages.latestOfKind.mockResolvedValue(row);
    await expect(facade.latestReviewRequestSms('b1')).resolves.toBe(row);
    expect(messages.latestOfKind).toHaveBeenCalledWith(
      'b1',
      SmsMessageKind.REVIEW_REQUEST,
    );
  });

  it('shortLink returns the short link of the booking with the scheme', async () => {
    const { facade, shortLinks } = setup();
    await expect(facade.shortLink('b1')).resolves.toBe('https://klendo.by/v/Ab3dE7k');
    expect(shortLinks.absoluteUrl).toHaveBeenCalledWith('b1');
  });

  it('resolveShortLink returns the booking id', async () => {
    const { facade, shortLinks } = setup();
    await expect(facade.resolveShortLink('Ab3dE7k')).resolves.toBe('b1');
    expect(shortLinks.resolve).toHaveBeenCalledWith('Ab3dE7k');
  });

  it('emailSettings reads the row or the defaults', async () => {
    const { facade } = setup({
      row: { ...defaultClientNotifications('l1'), emailStaffCancelled: false },
    });
    await expect(facade.emailSettings('l1')).resolves.toEqual({
      staffCreated: true,
      staffRescheduled: true,
      staffCancelled: false,
    });
  });

  it('smsSummary flags a problem by the last SMS', async () => {
    const { facade, messages } = setup();
    const sms = (status: SmsMessageStatus) =>
      ({ kind: SmsMessageKind.REMINDER, status, sentAt: null, finishedAt: null }) as SmsMessage;
    messages.recentByBookings.mockResolvedValue(
      new Map([
        ['b1', [sms(SmsMessageStatus.NOT_DELIVERED), sms(SmsMessageStatus.DELIVERED)]],
        ['b2', [sms(SmsMessageStatus.DELIVERED), sms(SmsMessageStatus.FAILED)]],
      ]),
    );
    const summary = await facade.smsSummary(['b1', 'b2']);
    expect(summary.get('b1')?.problem).toBe(true);
    expect(summary.get('b2')?.problem).toBe(false);
    expect(summary.get('b1')?.recent).toHaveLength(2);
  });
});

describe('ClientNotificationsFacade certificate SMS', () => {
  const values = {
    amount: '15.00 BYN',
    balance: '35.00 BYN',
    validUntil: '10.12.2026',
    code: 'K7M-4QX2',
    link: 'https://klendo.by/c/Ab3dE7kQ9z',
  };
  const input = (kind: SmsMessageKind) =>
    ({
      kind,
      accountId: 'a1',
      locationId: 'l1',
      phone: '+375291112233',
      clientName: 'Анна Смирнова',
      values,
    }) as Parameters<ClientNotificationsFacade['queueCertificateSms']>[0];
  const rowWith = (overrides: Record<string, unknown>) => ({
    ...defaultClientNotifications('l1'),
    ...overrides,
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(minsk('2026-12-02T12:00'));
  });
  afterEach(() => vi.useRealTimers());

  it('the link SMS has no switch: it is queued with the default text and the log of the account', async () => {
    const { facade, outbox } = setup();
    await facade.queueCertificateSms(input(SmsMessageKind.CERTIFICATE_LINK), tx);
    expect(outbox.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: SmsMessageKind.CERTIFICATE_LINK,
        accountId: 'a1',
        bookingId: null,
        locationId: 'l1',
        phone: '+375291112233',
        clientName: 'Анна Смирнова',
        text: 'Лотос: подарочный сертификат на 15.00 BYN до 10.12.2026: https://klendo.by/c/Ab3dE7kQ9z',
        sender: 'Lotos',
        sendAt: minsk('2026-12-02T12:00'),
      }),
      tx,
    );
  });

  it('the link SMS uses the own text of the location', async () => {
    const { facade, outbox } = setup({
      row: rowWith({ textCertificateLink: '{salon}: ваш подарок {code}' }),
    });
    await facade.queueCertificateSms(input(SmsMessageKind.CERTIFICATE_LINK), tx);
    expect(outbox.enqueue.mock.calls[0][0].text).toBe('Лотос: ваш подарок K7M-4QX2');
  });

  it('the link SMS without a connection is 409 SMS_NOT_CONNECTED and queues nothing', async () => {
    const { facade, outbox } = setup({ connection: null });
    await expect(
      facade.queueCertificateSms(input(SmsMessageKind.CERTIFICATE_LINK), tx),
    ).rejects.toMatchObject({ errorCode: 'SMS_NOT_CONNECTED' });
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it('the link SMS without a sender name counts as no connection', async () => {
    const { facade } = setup({
      connection: { status: SmsConnectionStatus.ACTIVE, sender: null },
    });
    await expect(
      facade.queueCertificateSms(input(SmsMessageKind.CERTIFICATE_LINK), tx),
    ).rejects.toMatchObject({ errorCode: 'SMS_NOT_CONNECTED' });
  });

  it('the automatic SMS are off by default: nothing is queued', async () => {
    const { facade, outbox } = setup();
    expect(
      await facade.queueCertificateSms(input(SmsMessageKind.CERTIFICATE_REDEEMED), tx),
    ).toBeNull();
    expect(
      await facade.queueCertificateSms(input(SmsMessageKind.CERTIFICATE_EXPIRING), tx),
    ).toBeNull();
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it('an automatic SMS that is on goes with its default text', async () => {
    const { facade, outbox } = setup({
      row: rowWith({ smsCertificateRedeemed: true, smsCertificateExpiring: true }),
    });
    await facade.queueCertificateSms(input(SmsMessageKind.CERTIFICATE_REDEEMED), tx);
    await facade.queueCertificateSms(input(SmsMessageKind.CERTIFICATE_EXPIRING), tx);
    expect(outbox.enqueue.mock.calls[0][0].text).toBe(
      'Лотос: оплачено сертификатом 15.00 BYN, остаток 35.00 BYN до 10.12.2026',
    );
    expect(outbox.enqueue.mock.calls[1][0].text).toBe(
      'Лотос: сертификат на 35.00 BYN действует до 10.12.2026: https://klendo.by/c/Ab3dE7kQ9z',
    );
  });

  it('an automatic SMS that is on but has no connection is silently skipped', async () => {
    const { facade, outbox } = setup({
      row: rowWith({ smsCertificateRedeemed: true }),
      connection: null,
    });
    expect(
      await facade.queueCertificateSms(input(SmsMessageKind.CERTIFICATE_REDEEMED), tx),
    ).toBeNull();
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it('at night waits for 9:00', async () => {
    vi.setSystemTime(minsk('2026-12-02T23:10'));
    const { facade, outbox } = setup({ row: rowWith({ smsCertificateRedeemed: true }) });
    await facade.queueCertificateSms(input(SmsMessageKind.CERTIFICATE_REDEEMED), tx);
    expect(outbox.enqueue.mock.calls[0][0].sendAt).toEqual(minsk('2026-12-03T09:00'));
  });

  it('without a transaction of the caller it opens its own', async () => {
    const { facade, outbox, messages } = setup();
    await facade.queueCertificateSms(input(SmsMessageKind.CERTIFICATE_LINK));
    expect(messages.transaction).toHaveBeenCalledTimes(1);
    expect(outbox.enqueue).toHaveBeenCalledTimes(1);
  });

  it('the mark of a one-off notice is read from the SMS log of the account', async () => {
    const { facade, messages } = setup();
    messages.existsForAccount.mockResolvedValue(true);
    expect(
      await facade.hasCertificateSms('a1', SmsMessageKind.CERTIFICATE_EXPIRING, tx),
    ).toBe(true);
    expect(messages.existsForAccount).toHaveBeenCalledWith(
      'a1',
      SmsMessageKind.CERTIFICATE_EXPIRING,
      tx,
    );
  });

  it('smsReady is true only with a connection that can send', async () => {
    expect(await setup().facade.smsReady('l1')).toBe(true);
    expect(await setup({ connection: null }).facade.smsReady('l1')).toBe(false);
  });

  it('the email switches are read from the settings of the location', async () => {
    const { facade } = setup({
      row: rowWith({ emailCertificateRedeemed: false, emailCertificateExpiring: true }),
    });
    expect(await facade.certificateEmailEnabled('l1', SmsMessageKind.CERTIFICATE_REDEEMED)).toBe(false);
    expect(await facade.certificateEmailEnabled('l1', SmsMessageKind.CERTIFICATE_EXPIRING)).toBe(true);
  });
});
