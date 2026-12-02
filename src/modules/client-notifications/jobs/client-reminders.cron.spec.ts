import {
  BookingStatus,
  LocationSmsReminder,
  SmsConnectionStatus,
  SmsMessageKind,
  SmsProviderKind,
  SmsReminderKind,
} from '@prisma/client';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import { SmsBooking } from '../interfaces/sms-booking.interface.js';
import { defaultClientNotifications } from '../rules/client-notification-defaults.rules.js';
import { reminderKey } from '../rules/sms-reminder.rules.js';
import { ClientNotificationSettingsService } from '../services/client-notification-settings.service.js';
import { BookingShortLinkService } from '../services/booking-short-link.service.js';
import { SmsBookingReader } from '../services/sms-booking-reader.service.js';
import { SmsLocationService } from '../services/sms-location.service.js';
import { SmsMessageService } from '../services/sms-message.service.js';
import { SmsOutboxService } from '../services/sms-outbox.service.js';
import { ClientRemindersCron } from './client-reminders.cron.js';

const MINSK = 'Europe/Minsk';
const minsk = (local: string) => new Date(`${local}+03:00`);

const reminder = (
  position: number,
  overrides: Partial<LocationSmsReminder>,
): LocationSmsReminder & { location: { timezone: string } } => ({
  id: `r${position}`,
  locationId: 'l1',
  position,
  enabled: true,
  kind: SmsReminderKind.HOURS_BEFORE,
  days: null,
  time: null,
  hours: 1,
  location: { timezone: MINSK },
  ...overrides,
});

const booking = (overrides: Partial<SmsBooking> = {}): SmsBooking => ({
  id: 'b1',
  locationId: 'l1',
  status: BookingStatus.CONFIRMED,
  startAt: minsk('2026-12-05T09:30'),
  createdAt: minsk('2026-12-01T10:00'),
  clientPhone: '+375291112233',
  clientFirstName: 'Анна',
  clientLastName: '',
  staffNames: [],
  ...overrides,
});

function setup(
  reminders: ReturnType<typeof reminder>[],
  bookings: SmsBooking[],
  used: string[] = [],
) {
  const settings = {
    enabledReminders: vi.fn().mockResolvedValue(reminders),
    get: vi.fn().mockResolvedValue(defaultClientNotifications('l1')),
  };
  const connections = {
    active: vi.fn().mockResolvedValue({
      status: SmsConnectionStatus.ACTIVE,
      sender: 'Lotos',
      provider: SmsProviderKind.SMS_ASSISTENT,
      gateway: {},
    }),
  };
  const reader = { remindable: vi.fn().mockResolvedValue(bookings) };
  const locations = {
    profile: vi.fn().mockResolvedValue({
      timezone: MINSK,
      salon: 'Лотос',
      address: '',
      locationPhone: '',
    }),
  };
  const messages = {
    reminderKeys: vi.fn().mockResolvedValue(new Set(used)),
    transaction: vi.fn((work: (tx: object) => Promise<unknown>) => work({})),
  };
  const outbox = { enqueue: vi.fn() };
  const shortLinks = {
    url: vi.fn((id: string) => Promise.resolve(`klendo.by/v/${id}`)),
  };
  const cron = new ClientRemindersCron(
    settings as unknown as ClientNotificationSettingsService,
    connections as unknown as SmsConnectionFacade,
    reader as unknown as SmsBookingReader,
    locations as unknown as SmsLocationService,
    messages as unknown as SmsMessageService,
    outbox as unknown as SmsOutboxService,
    shortLinks as unknown as BookingShortLinkService,
  );
  return { cron, outbox, reader, settings, shortLinks };
}

describe('ClientRemindersCron', () => {
  it('queues a due reminder shifted to 20:30, read within the lead window', async () => {
    const now = minsk('2026-12-04T20:30');
    const { cron, outbox, reader } = setup([reminder(1, {})], [booking()]);
    await expect(cron.run(now)).resolves.toBe(1);
    expect(reader.remindable).toHaveBeenCalledWith(
      'l1',
      now,
      new Date(now.getTime() + 14 * 3_600_000),
    );
    expect(outbox.enqueue.mock.calls[0][0]).toMatchObject({
      kind: SmsMessageKind.REMINDER,
      text: 'Лотос: ждём вас 05.12 в 09:30 klendo.by/v/b1',
      sendAt: minsk('2026-12-04T20:30'),
      reminderKey: reminderKey(booking().startAt, minsk('2026-12-04T20:30')),
      provider: SmsProviderKind.SMS_ASSISTENT,
    });
  });

  it('reminds a request waiting for confirmation too', async () => {
    const { cron, outbox } = setup(
      [reminder(1, {})],
      [booking({ status: BookingStatus.PENDING })],
    );
    await expect(cron.run(minsk('2026-12-04T20:30'))).resolves.toBe(1);
    expect(outbox.enqueue).toHaveBeenCalledTimes(1);
  });

  it('a text without {link} creates no short link', async () => {
    const { cron, outbox, settings, shortLinks } = setup(
      [reminder(1, {})],
      [booking()],
    );
    settings.get.mockResolvedValue({
      ...defaultClientNotifications('l1'),
      textReminder: '{salon}: ждём вас {date} в {time}',
    });
    await cron.run(minsk('2026-12-04T20:30'));
    expect(shortLinks.url).not.toHaveBeenCalled();
    expect(outbox.enqueue.mock.calls[0][0].text).toBe(
      'Лотос: ждём вас 05.12 в 09:30',
    );
  });

  it('two reminders landing on the same 20:30 send one SMS', async () => {
    const { cron, outbox } = setup(
      [reminder(1, {}), reminder(2, { hours: 3 })],
      [booking()],
    );
    await cron.run(minsk('2026-12-04T21:00'));
    expect(outbox.enqueue).toHaveBeenCalledTimes(1);
  });

  it('skips a reminder already sent', async () => {
    const sendAt = minsk('2026-12-04T20:30');
    const { cron, outbox } = setup(
      [reminder(1, {})],
      [booking()],
      [`b1|${reminderKey(booking().startAt, sendAt)}`],
    );
    await cron.run(minsk('2026-12-04T20:31'));
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it('skips a booking made after its 20:30', async () => {
    const { cron, outbox } = setup(
      [reminder(1, {})],
      [booking({ createdAt: minsk('2026-12-04T22:00') })],
    );
    await cron.run(minsk('2026-12-04T22:01'));
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it('a race on the unique key is skipped', async () => {
    const { cron, outbox } = setup([reminder(1, {})], [booking()]);
    outbox.enqueue.mockRejectedValue({ code: 'P2002' });
    await expect(cron.run(minsk('2026-12-04T20:30'))).resolves.toBe(0);
  });
});
