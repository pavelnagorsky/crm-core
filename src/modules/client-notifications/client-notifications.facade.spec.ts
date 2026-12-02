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
    deleteWaitingEvents: vi.fn(),
    recentByBookings: vi.fn(),
    isProblem: SmsMessageService.prototype.isProblem,
  };
  const outbox = { enqueue: vi.fn() };
  const shortLinks = {
    url: vi.fn().mockResolvedValue('klendo.by/v/Ab3dE7k'),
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
  return { facade, outbox, messages, shortLinks };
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
