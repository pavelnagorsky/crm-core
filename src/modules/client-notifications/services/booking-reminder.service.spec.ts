import { BookingStatus, SmsReminderKind } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { ReminderChannelRule } from '../interfaces/reminder-channel-rule.interface.js';
import { reminderSchedule } from '../rules/sms-reminder.rules.js';
import { noticeBooking } from '../testing/notice-booking.fixture.js';
import { BookingReminderService } from './booking-reminder.service.js';

const MINSK = 'Europe/Minsk';
const DAY_BEFORE: ReminderChannelRule = {
  kind: SmsReminderKind.DAYS_AT_TIME,
  days: 1,
  time: '18:00',
  hours: null,
  enabled: true,
  telegram: true,
};
const HOURS_BEFORE: ReminderChannelRule = {
  kind: SmsReminderKind.HOURS_BEFORE,
  days: null,
  time: null,
  hours: 3,
  enabled: false,
  telegram: true,
};
const AT_DAY_BEFORE = new Date('2026-12-04T15:00:00Z');
const AT_HOURS_BEFORE = new Date('2026-12-05T09:00:00Z');
const EARLY = new Date('2026-12-02T09:00:00Z');

const [dayKey, hourKey] = reminderSchedule(
  noticeBooking(),
  [DAY_BEFORE, HOURS_BEFORE],
  MINSK,
).map(({ reminderKey }) => reminderKey);

function setup({
  rules = [DAY_BEFORE, HOURS_BEFORE],
  bySms = [],
  byBot = [],
  booking = noticeBooking(),
  row: current = null,
}: {
  rules?: ReminderChannelRule[];
  bySms?: string[];
  byBot?: string[];
  booking?: NoticeBooking;
  row?: { sendAt: Date; reminderKey: string } | null;
} = {}) {
  const publish = vi.fn();
  const row = {
    findUnique: vi.fn().mockResolvedValue(current),
    upsert: vi.fn(),
    deleteMany: vi.fn(),
  };
  const db = { bookingReminder: row } as never;
  const service = new BookingReminderService(
    testDb(db),
    { publish } as never,
    { findForReminder: async () => booking } as never,
    { enabledRules: async () => rules } as never,
    { profile: async () => ({ timezone: MINSK }) } as never,
    {
      reminderKeys: async () => new Set(bySms.map((key) => `b1|${key}`)),
    } as never,
    { reminderKeys: async () => byBot } as never,
  );
  return { service, db, row, publish };
}

describe('BookingReminderService', () => {
  it('skips a reminder already made by SMS or by the bot', async () => {
    const none = setup();
    await inTransaction(none.db, () => none.service.sync('b1', EARLY));
    expect(none.row.upsert.mock.calls[0][0].update.sendAt).toEqual(
      AT_DAY_BEFORE,
    );
    for (const used of [{ bySms: [dayKey] }, { byBot: [dayKey] }]) {
      const { service, db, row } = setup(used);
      await inTransaction(db, () => service.sync('b1', EARLY));
      expect(row.upsert.mock.calls[0][0].update.sendAt).toEqual(
        AT_HOURS_BEFORE,
      );
    }
    const both = setup({ bySms: [dayKey], byBot: [hourKey] });
    await inTransaction(both.db, () => both.service.sync('b1', EARLY));
    expect(both.row.upsert).not.toHaveBeenCalled();
    expect(
      await inTransaction(both.db, () =>
        both.service.dueNow(noticeBooking(), dayKey, AT_HOURS_BEFORE),
      ),
    ).toEqual([]);
  });

  it('due reminders name their channels', async () => {
    const { service, db } = setup();
    expect(
      await inTransaction(db, () =>
        service.dueNow(noticeBooking(), dayKey, AT_HOURS_BEFORE),
      ),
    ).toMatchObject([
      { reminderKey: dayKey, sms: true, telegram: true },
      { reminderKey: hourKey, sms: false, telegram: true },
    ]);
  });

  describe('a moment that has passed', () => {
    const LATE = new Date('2026-12-04T19:00:00Z');

    it('is not planned after a move or a new rule: only the next one is', async () => {
      const { service, db, row, publish } = setup();
      await inTransaction(db, () => service.sync('b1', LATE));
      expect(row.upsert.mock.calls[0][0].create).toEqual({
        bookingId: 'b1',
        sendAt: AT_HOURS_BEFORE,
        reminderKey: hourKey,
      });
      expect(publish.mock.calls[0][1].deliverAt).toEqual(AT_HOURS_BEFORE);
    });

    it('does not come out beside the planned one', async () => {
      const { service, db } = setup();
      expect(
        await inTransaction(db, () =>
          service.dueNow(noticeBooking(), hourKey, AT_HOURS_BEFORE),
        ),
      ).toMatchObject([{ reminderKey: hourKey }]);
    });

    it('nothing ahead: no row, and an old one of another time goes', async () => {
      const { service, db, row } = setup({
        rules: [DAY_BEFORE],
        row: { sendAt: LATE, reminderKey: 'the key before the move' },
      });
      await inTransaction(db, () => service.sync('b1', LATE));
      expect(row.upsert).not.toHaveBeenCalled();
      expect(row.deleteMany).toHaveBeenCalled();
    });

    it('one planned in time stays through an edit of the booking: its event is late or SMS are not connected', async () => {
      for (const sendAt of [AT_DAY_BEFORE, new Date('2026-12-04T19:05:00Z')]) {
        const { service, db, row } = setup({
          row: { sendAt, reminderKey: dayKey },
        });
        await inTransaction(db, () => service.sync('b1', LATE));
        expect(row.upsert).not.toHaveBeenCalled();
        expect(row.deleteMany).not.toHaveBeenCalled();
      }
    });

    it('one given up (for Telegram only, without a chat) is not brought back by a later edit', async () => {
      const first = setup({
        row: { sendAt: AT_DAY_BEFORE, reminderKey: dayKey },
      });
      await inTransaction(first.db, () =>
        first.service.sync('b1', AT_DAY_BEFORE, new Set([dayKey])),
      );
      expect(first.row.upsert.mock.calls[0][0].update).toEqual({
        sendAt: AT_HOURS_BEFORE,
        reminderKey: hourKey,
      });
      const later = setup({
        row: { sendAt: AT_HOURS_BEFORE, reminderKey: hourKey },
      });
      await inTransaction(later.db, () => later.service.sync('b1', LATE));
      expect(later.row.upsert).not.toHaveBeenCalled();
      expect(
        await inTransaction(later.db, () =>
          later.service.dueNow(noticeBooking(), hourKey, AT_HOURS_BEFORE),
        ),
      ).toHaveLength(1);
    });
  });

  it('plans a reminder for a client without a phone: they may read the bot', async () => {
    const { service, db, row } = setup({
      booking: noticeBooking({ clientPhone: null }),
    });
    await inTransaction(db, () => service.sync('b1', EARLY));
    expect(row.upsert).toHaveBeenCalled();
  });

  it('upcoming: only what reaches the client', async () => {
    const { service } = setup();
    const next = (sms: boolean, telegram: boolean, now = EARLY) =>
      service.upcoming(noticeBooking(), now, { sms, telegram });
    expect(await next(true, false)).toMatchObject({ sendAt: AT_DAY_BEFORE });
    expect(await next(false, false)).toBeNull();
    const after = setup({ byBot: [dayKey] }).service;
    expect(
      await after.upcoming(noticeBooking(), EARLY, {
        sms: true,
        telegram: false,
      }),
    ).toBeNull();
    expect(
      await after.upcoming(noticeBooking(), EARLY, {
        sms: true,
        telegram: true,
      }),
    ).toMatchObject({ sendAt: AT_HOURS_BEFORE, sms: false, telegram: true });
  });

  it('goesBySms: by the switch of that very reminder', async () => {
    const { service, db } = setup();
    expect(
      await inTransaction(db, () => service.goesBySms(noticeBooking(), dayKey)),
    ).toBe(true);
    expect(
      await inTransaction(db, () =>
        service.goesBySms(noticeBooking(), hourKey),
      ),
    ).toBe(false);
  });

  it('«Напомню за день» only when that reminder is still ahead', async () => {
    const { service } = setup();
    expect(await service.remindsDayBefore(noticeBooking(), EARLY)).toBe(true);
    expect(
      await service.remindsDayBefore(noticeBooking(), AT_HOURS_BEFORE),
    ).toBe(false);
    expect(
      await setup({ rules: [HOURS_BEFORE] }).service.remindsDayBefore(
        noticeBooking(),
        EARLY,
      ),
    ).toBe(false);
    expect(
      await service.remindsDayBefore(
        noticeBooking({ status: BookingStatus.CANCELLED }),
        EARLY,
      ),
    ).toBe(false);
  });
});
