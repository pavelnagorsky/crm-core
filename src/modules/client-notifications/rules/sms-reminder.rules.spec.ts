import { SmsReminderKind } from '@prisma/client';
import { SmsReminderRule } from '../interfaces/sms-reminder-rule.interface.js';
import {
  SMS_REMINDER_TIMES,
  dueReminders,
  fromPlanned,
  hasDuplicateReminders,
  reminderDue,
  reminderKey,
  nextReminder,
} from './sms-reminder.rules.js';

const MINSK = 'Europe/Minsk';
const BERLIN = 'Europe/Berlin';
const minsk = (local: string) => new Date(`${local}+03:00`);

const hours = (n: number): SmsReminderRule => ({
  kind: SmsReminderKind.HOURS_BEFORE,
  hours: n,
  days: null,
  time: null,
});
const daysAt = (days: number, time: string): SmsReminderRule => ({
  kind: SmsReminderKind.DAYS_AT_TIME,
  days,
  time,
  hours: null,
});

describe('reminderDue', () => {
  it('hours before the start', () => {
    expect(reminderDue(minsk('2026-12-05T15:00'), hours(2), MINSK)).toEqual(
      minsk('2026-12-05T13:00'),
    );
  });

  it('days before at the location time', () => {
    expect(
      reminderDue(minsk('2026-12-05T09:30'), daysAt(1, '12:00'), MINSK),
    ).toEqual(minsk('2026-12-04T12:00'));
    expect(
      reminderDue(minsk('2026-12-01T10:00'), daysAt(3, '18:30'), MINSK),
    ).toEqual(minsk('2026-11-28T18:30'));
  });

  it('days before across a DST change keeps the wall time', () => {
    // Visit 2026-03-30 10:00 CEST; 2 days before at 12:00 is 2026-03-28 12:00 CET = 11:00Z.
    expect(
      reminderDue(new Date('2026-03-30T08:00:00Z'), daysAt(2, '12:00'), BERLIN),
    ).toEqual(new Date('2026-03-28T11:00:00Z'));
  });
});

describe('dueReminders', () => {
  const created = minsk('2026-11-01T10:00');

  it('sends a due reminder once with a key of the start and the moment', () => {
    const startAt = minsk('2026-12-05T15:00');
    const now = minsk('2026-12-04T12:00');
    expect(
      dueReminders(
        { startAt, createdAt: created },
        [daysAt(1, '12:00')],
        MINSK,
        now,
      ),
    ).toEqual([
      {
        sendAt: minsk('2026-12-04T12:00'),
        reminderKey: reminderKey(startAt, minsk('2026-12-04T12:00')),
      },
    ]);
  });

  it('waits until the moment comes', () => {
    expect(
      dueReminders(
        { startAt: minsk('2026-12-05T15:00'), createdAt: created },
        [hours(1)],
        MINSK,
        minsk('2026-12-05T13:59'),
      ),
    ).toEqual([]);
  });

  it('visit at 9:30, an hour before, goes at 20:30 the evening before', () => {
    const due = dueReminders(
      { startAt: minsk('2026-12-05T09:30'), createdAt: created },
      [hours(1)],
      MINSK,
      minsk('2026-12-04T20:30'),
    );
    expect(due.map((r) => r.sendAt)).toEqual([minsk('2026-12-04T20:30')]);
  });

  it('visit at 22:00, an hour before, goes at 20:30 the same day', () => {
    const due = dueReminders(
      { startAt: minsk('2026-12-05T22:00'), createdAt: created },
      [hours(1)],
      MINSK,
      minsk('2026-12-05T20:31'),
    );
    expect(due.map((r) => r.sendAt)).toEqual([minsk('2026-12-05T20:30')]);
  });

  it('skips a reminder whose 20:30 passed before the booking was made', () => {
    expect(
      dueReminders(
        {
          startAt: minsk('2026-12-05T09:30'),
          createdAt: minsk('2026-12-04T22:00'),
        },
        [hours(1)],
        MINSK,
        minsk('2026-12-04T22:01'),
      ),
    ).toEqual([]);
  });

  it('skips a reminder due before the booking was made, keeps a later one', () => {
    const due = dueReminders(
      {
        startAt: minsk('2026-12-05T15:00'),
        createdAt: minsk('2026-12-04T13:00'),
      },
      [daysAt(1, '12:00'), hours(1)],
      MINSK,
      minsk('2026-12-05T14:00'),
    );
    expect(due.map((r) => r.sendAt)).toEqual([minsk('2026-12-05T14:00')]);
  });

  it('nothing once the visit has started', () => {
    expect(
      dueReminders(
        { startAt: minsk('2026-12-05T15:00'), createdAt: created },
        [hours(1)],
        MINSK,
        minsk('2026-12-05T15:00'),
      ),
    ).toEqual([]);
  });

  it('two reminders shifted to the same 20:30 send one SMS', () => {
    // Visit at 9:30: 1 hour before (8:30) and 3 hours before (6:30) both go at 20:30.
    const due = dueReminders(
      { startAt: minsk('2026-12-05T09:30'), createdAt: created },
      [hours(1), hours(3)],
      MINSK,
      minsk('2026-12-04T21:00'),
    );
    expect(due).toHaveLength(1);
    expect(due[0].sendAt).toEqual(minsk('2026-12-04T20:30'));
  });

  it('a moved visit gets a new key for the same moment', () => {
    const sendAt = minsk('2026-12-04T12:00');
    expect(reminderKey(minsk('2026-12-05T15:00'), sendAt)).not.toBe(
      reminderKey(minsk('2026-12-05T16:00'), sendAt),
    );
    expect(
      reminderKey(minsk('2026-12-05T15:00'), sendAt).length,
    ).toBeLessThanOrEqual(64);
  });
});

describe('fromPlanned', () => {
  const due = [
    { reminderKey: 'k1', sendAt: minsk('2026-12-04T12:00') },
    { reminderKey: 'k2', sendAt: minsk('2026-12-05T12:00') },
  ];

  it('leaves out what was past before the plan, and all of it when the plan is out of date', () => {
    expect(fromPlanned(due, 'k1')).toEqual(due);
    expect(fromPlanned(due, 'k2')).toEqual([due[1]]);
    expect(fromPlanned(due, 'k0')).toEqual([]);
  });
});

describe('nextReminder', () => {
  const startAt = minsk('2026-12-05T15:00');
  const created = minsk('2026-12-01T10:00');
  const now = minsk('2026-12-04T10:00');

  it('the earliest moment not used yet', () => {
    const rules = [hours(1), hours(3)];
    const next = nextReminder(
      { startAt, createdAt: created },
      rules,
      MINSK,
      new Set(),
      now,
    );
    expect(next?.sendAt).toEqual(minsk('2026-12-05T12:00'));
    const used = new Set([reminderKey(startAt, minsk('2026-12-05T12:00'))]);
    expect(
      nextReminder({ startAt, createdAt: created }, rules, MINSK, used, now)
        ?.sendAt,
    ).toEqual(minsk('2026-12-05T14:00'));
  });

  it('a moment that has passed is not planned', () => {
    const rules = [hours(1), hours(3)];
    const at = (time: string) =>
      nextReminder(
        { startAt, createdAt: created },
        rules,
        MINSK,
        new Set(),
        minsk(time),
      )?.sendAt;
    expect(at('2026-12-05T12:30')).toEqual(minsk('2026-12-05T14:00'));
    expect(at('2026-12-05T14:30')).toBeUndefined();
  });

  it('nothing when all are used or the visit has started', () => {
    const used = new Set([reminderKey(startAt, minsk('2026-12-05T14:00'))]);
    expect(
      nextReminder(
        { startAt, createdAt: created },
        [hours(1)],
        MINSK,
        used,
        now,
      ),
    ).toBeNull();
    expect(
      nextReminder(
        { startAt, createdAt: created },
        [hours(1)],
        MINSK,
        new Set(),
        minsk('2026-12-05T15:00'),
      ),
    ).toBeNull();
  });
});

describe('hasDuplicateReminders', () => {
  it('same kind and values', () => {
    expect(hasDuplicateReminders([hours(1), hours(1)])).toBe(true);
    expect(
      hasDuplicateReminders([daysAt(1, '12:00'), daysAt(1, '12:00')]),
    ).toBe(true);
  });

  it('different values or kinds', () => {
    expect(hasDuplicateReminders([hours(1), hours(2)])).toBe(false);
    expect(
      hasDuplicateReminders([daysAt(1, '12:00'), daysAt(1, '12:30')]),
    ).toBe(false);
    expect(hasDuplicateReminders([daysAt(1, '12:00'), hours(24)])).toBe(false);
  });
});

it('reminder times go every 30 minutes', () => {
  expect(SMS_REMINDER_TIMES).toHaveLength(48);
  expect(SMS_REMINDER_TIMES[0]).toBe('00:00');
  expect(SMS_REMINDER_TIMES[25]).toBe('12:30');
  expect(SMS_REMINDER_TIMES[47]).toBe('23:30');
});
