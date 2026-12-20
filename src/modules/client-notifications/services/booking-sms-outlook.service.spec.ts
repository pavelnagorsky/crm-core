import { BookingStatus } from '@prisma/client';
import { SmsBooking } from '../interfaces/sms-booking.interface.js';
import { BookingSmsOutlookService } from './booking-sms-outlook.service.js';

const NOW = new Date('2026-12-02T09:00:00Z');

function smsBooking(overrides: Partial<SmsBooking> = {}): SmsBooking {
  return {
    id: 'b1',
    locationId: 'l1',
    status: BookingStatus.CONFIRMED,
    startAt: new Date('2026-12-05T12:00:00Z'),
    createdAt: NOW,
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
  current = smsBooking() as SmsBooking | null,
  connected = true,
  row = {} as Record<string, unknown>,
} = {}) {
  const reminders = {
    upcoming: vi
      .fn()
      .mockResolvedValue({ sendAt: new Date('2026-12-04T12:00:00Z') }),
  };
  const service = new BookingSmsOutlookService(
    { findForReminder: vi.fn().mockResolvedValue(current) } as never,
    {
      find: vi.fn().mockResolvedValue(connected ? { id: 'c1' } : null),
    } as never,
    {
      get: vi.fn().mockResolvedValue({
        smsSelfBooked: true,
        textSelfBooked: null,
        smsRequestConfirmed: true,
        ...row,
      }),
    } as never,
    {
      profile: vi.fn().mockResolvedValue({ timezone: 'Europe/Minsk' }),
    } as never,
    reminders as never,
  );
  return { service, reminders };
}

const NONE = {
  nextReminderAt: null,
  confirmationSms: false,
  bookedSmsWithLink: false,
};

describe('BookingSmsOutlookService', () => {
  it('a confirmed visit: the reminder time and the booking SMS with its link', async () => {
    const { service } = setup();
    expect(await service.outlook('b1', NOW)).toEqual({
      nextReminderAt: new Date('2026-12-04T12:00:00Z'),
      confirmationSms: false,
      bookedSmsWithLink: true,
    });
  });

  it('a request: the confirmation SMS while the event is on', async () => {
    const pending = smsBooking({ status: BookingStatus.PENDING });
    expect(
      (await setup({ current: pending }).service.outlook('b1', NOW))
        .confirmationSms,
    ).toBe(true);
    expect(
      (
        await setup({
          current: pending,
          row: { smsRequestConfirmed: false },
        }).service.outlook('b1', NOW)
      ).confirmationSms,
    ).toBe(false);
  });

  it('promises nothing without a ready connection, a phone or an upcoming visit', async () => {
    expect(
      await setup({ connected: false }).service.outlook('b1', NOW),
    ).toEqual(NONE);
    expect(
      await setup({
        current: smsBooking({ clientPhone: ' ' }),
      }).service.outlook('b1', NOW),
    ).toEqual(NONE);
    expect(
      await setup({ current: smsBooking({ startAt: NOW }) }).service.outlook(
        'b1',
        NOW,
      ),
    ).toEqual(NONE);
    expect(await setup({ current: null }).service.outlook('b1', NOW)).toEqual(
      NONE,
    );
  });

  it('no link promised when the booking SMS is off, its text has no link or it waits past the visit', async () => {
    const off = setup({ row: { smsSelfBooked: false } });
    expect((await off.service.outlook('b1', NOW)).bookedSmsWithLink).toBe(
      false,
    );
    const custom = setup({ row: { textSelfBooked: '{salon}: ждём вас' } });
    expect((await custom.service.outlook('b1', NOW)).bookedSmsWithLink).toBe(
      false,
    );
    // 23:30 in Minsk: the SMS waits for 9:00, after the 8:30 visit.
    const night = setup({
      current: smsBooking({ startAt: new Date('2026-12-03T05:30:00Z') }),
    });
    expect(
      (await night.service.outlook('b1', new Date('2026-12-02T20:30:00Z')))
        .bookedSmsWithLink,
    ).toBe(false);
  });

  it('no reminder time when no reminder will go', async () => {
    const { service, reminders } = setup();
    reminders.upcoming.mockResolvedValue(null);
    expect((await service.outlook('b1', NOW)).nextReminderAt).toBeNull();
  });
});
