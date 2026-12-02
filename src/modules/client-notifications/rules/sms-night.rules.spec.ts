import { eventSendAt, isNight, reminderSendAt } from './sms-night.rules.js';

const MINSK = 'Europe/Minsk'; // UTC+3, no DST
const BERLIN = 'Europe/Berlin'; // CET/CEST

/** Minsk wall time to UTC. */
const minsk = (local: string) => new Date(`${local}+03:00`);

describe('isNight', () => {
  it.each([
    ['2026-12-02T20:59', false],
    ['2026-12-02T21:00', true],
    ['2026-12-02T23:30', true],
    ['2026-12-03T00:00', true],
    ['2026-12-03T08:59', true],
    ['2026-12-03T09:00', false],
    ['2026-12-03T14:00', false],
  ])('%s in Minsk is night: %s', (local, night) => {
    expect(isNight(minsk(local), MINSK)).toBe(night);
  });

  it('reads the location zone, not UTC', () => {
    // 19:00 UTC is 22:00 in Minsk and 20:00 in Berlin in winter.
    const at = new Date('2026-12-02T19:00:00Z');
    expect(isNight(at, MINSK)).toBe(true);
    expect(isNight(at, BERLIN)).toBe(false);
  });
});

describe('reminderSendAt', () => {
  it('keeps a reminder due in the day', () => {
    const due = minsk('2026-12-02T12:00');
    expect(reminderSendAt(due, MINSK)).toEqual(due);
  });

  it('visit at 9:30, an hour before: 20:30 the evening before', () => {
    expect(reminderSendAt(minsk('2026-12-03T08:30'), MINSK)).toEqual(
      minsk('2026-12-02T20:30'),
    );
  });

  it('visit at 22:00, an hour before: 20:30 the same day', () => {
    expect(reminderSendAt(minsk('2026-12-02T21:00'), MINSK)).toEqual(
      minsk('2026-12-02T20:30'),
    );
  });

  it('due right after midnight: 20:30 of the day before', () => {
    expect(reminderSendAt(minsk('2026-12-03T00:00'), MINSK)).toEqual(
      minsk('2026-12-02T20:30'),
    );
  });

  it('crosses a month', () => {
    expect(reminderSendAt(minsk('2027-01-01T07:00'), MINSK)).toEqual(
      minsk('2026-12-31T20:30'),
    );
  });

  it('spring forward in Berlin: 20:30 CET of the evening before', () => {
    // 2026-03-29 08:30 CEST = 06:30Z; the evening before is still CET (UTC+1).
    expect(reminderSendAt(new Date('2026-03-29T06:30:00Z'), BERLIN)).toEqual(
      new Date('2026-03-28T19:30:00Z'),
    );
  });

  it('fall back in Berlin: 20:30 CEST of the evening before', () => {
    // 2026-10-25 08:00 CET = 07:00Z; 2026-10-24 20:30 CEST = 18:30Z.
    expect(reminderSendAt(new Date('2026-10-25T07:00:00Z'), BERLIN)).toEqual(
      new Date('2026-10-24T18:30:00Z'),
    );
  });
});

describe('eventSendAt', () => {
  it('keeps a moment of the day', () => {
    const at = minsk('2026-12-02T15:10');
    expect(eventSendAt(at, MINSK)).toEqual(at);
  });

  it('late evening waits for 9:00 the next day', () => {
    expect(eventSendAt(minsk('2026-12-02T23:00'), MINSK)).toEqual(
      minsk('2026-12-03T09:00'),
    );
  });

  it('21:00 sharp waits for 9:00 the next day', () => {
    expect(eventSendAt(minsk('2026-12-02T21:00'), MINSK)).toEqual(
      minsk('2026-12-03T09:00'),
    );
  });

  it('early morning waits for 9:00 the same day', () => {
    expect(eventSendAt(minsk('2026-12-03T03:00'), MINSK)).toEqual(
      minsk('2026-12-03T09:00'),
    );
  });

  it('9:00 sharp goes at once', () => {
    const at = minsk('2026-12-03T09:00');
    expect(eventSendAt(at, MINSK)).toEqual(at);
  });

  it('a staff change at 20:59 sent 2 minutes later waits for 9:00', () => {
    const noticeAt = new Date(minsk('2026-12-02T20:59').getTime() + 120_000);
    expect(eventSendAt(noticeAt, MINSK)).toEqual(minsk('2026-12-03T09:00'));
  });

  it('spring forward in Berlin: 9:00 CEST', () => {
    // 2026-03-29 01:00 CET = 00:00Z, the clocks jump at 2:00.
    expect(eventSendAt(new Date('2026-03-29T00:00:00Z'), BERLIN)).toEqual(
      new Date('2026-03-29T07:00:00Z'),
    );
  });

  it('fall back in Berlin: 9:00 CET after the repeated hour', () => {
    // 2026-10-25 02:30 CEST = 00:30Z.
    expect(eventSendAt(new Date('2026-10-25T00:30:00Z'), BERLIN)).toEqual(
      new Date('2026-10-25T08:00:00Z'),
    );
  });
});
