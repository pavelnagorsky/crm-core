import { BookingClientNoticeType, BookingStatus, Prisma } from '@prisma/client';
import { ClientNoticeChannel } from '../enums/client-notice-channel.enum.js';
import { BookingNoticeBooking } from '../interfaces/booking-notice-booking.interface.js';
import { ClientNotificationsRow } from '../interfaces/client-notifications-row.interface.js';
import { defaultClientNotifications } from '../rules/client-notification-defaults.rules.js';
import { fakeNoticeStore, knownRow } from '../testing/fake-notice-store.js';
import { BookingNoticePreviewService } from './booking-notice-preview.service.js';

const NOW = new Date('2026-12-04T10:00:00Z');
const START = new Date('2026-12-10T10:00:00Z');
const MOVED = new Date('2026-12-10T12:00:00Z');
const WINDOW_END = new Date('2026-12-04T10:02:00Z');
const { CREATED, RESCHEDULED, CANCELLED } = BookingClientNoticeType;

function booking(
  overrides: Partial<BookingNoticeBooking & { id: string }> = {},
): BookingNoticeBooking & { id: string } {
  return {
    id: 'b1',
    locationId: 'l1',
    status: BookingStatus.CONFIRMED,
    startAt: START,
    updatedAt: NOW,
    clientEmail: 'anna@example.com',
    clientId: 'c1',
    clientPhone: '+375291112233',
    notifyClient: true,
    groupSessionId: null,
    fromWaitlist: false,
    createdByUserId: null,
    items: [{ staffId: 's1' }],
    ...overrides,
  };
}

function setup(
  channel: ClientNoticeChannel | null = null,
  row: Partial<ClientNotificationsRow> = {},
) {
  const store = fakeNoticeStore();
  const preview = new BookingNoticePreviewService(
    store.notices,
    {
      profile: vi.fn().mockResolvedValue({ timezone: 'Europe/Minsk' }),
    } as never,
    { channel: vi.fn(async () => channel) } as never,
    {
      get: async () => ({ ...defaultClientNotifications('l1'), ...row }),
    } as never,
  );
  return { store, preview };
}

describe('BookingNoticePreviewService', () => {
  it('known: what the client knows by the row, null without one or when they have not heard', async () => {
    const { store, preview } = setup();
    expect(await preview.known('b1')).toBeNull();
    store.seed({ bookingId: 'b1', dueAt: NOW });
    expect(await preview.known('b1')).toBeNull();
    store.seed(knownRow(START, 2));
    expect(await preview.known('b1')).toEqual({
      status: BookingStatus.CONFIRMED,
      startAt: START,
      total: new Prisma.Decimal('45.00'),
      staffIds: ['s1'],
    });
  });

  it('expected: a new booking waits for its confirmation after the undo window', async () => {
    const { preview } = setup();
    expect(await preview.expected(null, booking(), NOW)).toEqual({
      type: CREATED,
      sendAt: WINDOW_END,
      channel: null,
      email: true,
    });
  });

  it('expected at night: the bot tells it in two minutes, SMS at 9:00', async () => {
    const at = new Date('2026-12-04T20:00:00Z');
    const bot = setup(ClientNoticeChannel.TELEGRAM).preview;
    expect(await bot.expected(null, booking(), at)).toEqual({
      type: CREATED,
      sendAt: new Date('2026-12-04T20:02:00Z'),
      channel: ClientNoticeChannel.TELEGRAM,
      email: true,
    });
    const sms = setup(ClientNoticeChannel.SMS).preview;
    expect(await sms.expected(null, booking(), at)).toEqual({
      type: CREATED,
      sendAt: new Date('2026-12-05T06:00:00Z'),
      channel: ClientNoticeChannel.SMS,
      email: true,
    });
  });

  it('the email: with an address, and when the location sends it', async () => {
    const email = async (
      { preview }: ReturnType<typeof setup>,
      over: Parameters<typeof booking>[0] = {},
    ) => (await preview.expected(null, booking(over), NOW))?.email;
    expect(await email(setup())).toBe(true);
    expect(await email(setup(), { clientEmail: null })).toBe(false);
    expect(await email(setup(null, { emailStaffCreated: false }))).toBe(false);
    // From the waitlist: only in place of a message.
    const waitlist = { fromWaitlist: true };
    expect(await email(setup(), waitlist)).toBe(true);
    expect(await email(setup(ClientNoticeChannel.SMS), waitlist)).toBe(false);
  });

  it('expected: a move and a cancellation against what the client knows', async () => {
    const { preview } = setup();
    const known = {
      status: BookingStatus.CONFIRMED,
      startAt: START,
      total: new Prisma.Decimal('45.00'),
      staffIds: ['s1'],
    };
    expect(
      (await preview.expected(known, booking({ startAt: MOVED }), NOW))?.type,
    ).toBe(RESCHEDULED);
    expect(
      (
        await preview.expected(
          known,
          booking({ status: BookingStatus.CANCELLED }),
          NOW,
        )
      )?.type,
    ).toBe(CANCELLED);
  });

  it('expected: nothing when the booking is as the client knows it', async () => {
    const { preview } = setup();
    const known = {
      status: BookingStatus.CONFIRMED,
      startAt: START,
      total: new Prisma.Decimal('45.00'),
      staffIds: ['s1'],
    };
    expect(await preview.expected(known, booking(), NOW)).toBeNull();
  });

  it('pending: the notices of planned checks that still have something to say', async () => {
    const { store, preview } = setup();
    store.seed({
      ...knownRow(START, 2),
      bookingId: 'moved',
      dueAt: WINDOW_END,
    });
    store.seed({
      ...knownRow(START, 2),
      bookingId: 'undone',
      dueAt: WINDOW_END,
    });
    store.seed({ ...knownRow(START, 2), bookingId: 'idle' });
    store.seed({ bookingId: 'fresh', dueAt: WINDOW_END });
    const pending = await preview.pending(
      [
        booking({ id: 'moved', startAt: MOVED }),
        booking({ id: 'undone' }),
        booking({ id: 'idle', startAt: MOVED }),
        booking({ id: 'fresh' }),
        booking({ id: 'unknown' }),
      ],
      NOW,
    );
    expect([...pending.entries()]).toEqual([
      [
        'moved',
        { type: RESCHEDULED, sendAt: WINDOW_END, channel: null, email: true },
      ],
      [
        'fresh',
        { type: CREATED, sendAt: WINDOW_END, channel: null, email: true },
      ],
    ]);
  });
});
