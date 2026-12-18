import { DurationMode } from '@prisma/client';
import { ServiceDuration } from '../../services/interfaces/service-duration.interface.js';
import {
  cabinetDuration,
  chosenDurations,
  lineDuration,
  lineInterval,
  lineSpan,
} from './line-duration.rules.js';

const fixed = {
  durationMode: DurationMode.FIXED,
  durationMinutes: 60,
  durationMinMinutes: null,
  durationMaxMinutes: null,
  durationStepMinutes: null,
};
const hourly = {
  durationMode: DurationMode.RANGE,
  durationMinutes: 120,
  durationMinMinutes: 60,
  durationMaxMinutes: 240,
  durationStepMinutes: 30,
};
const invalid = { errorCode: 'BOOKING_DURATION_INVALID' };
const HOUR = 3_600_000;

describe('line duration', () => {
  it('keeps the catalog length when nothing is asked', () => {
    expect(lineDuration(fixed, undefined, 'online')).toBe(60);
    expect(lineDuration(hourly, null, 'cabinet')).toBe(120);
  });

  it('takes only the catalog length of a fixed service', () => {
    expect(lineDuration(fixed, 60, 'cabinet')).toBe(60);
    expect(() => lineDuration(fixed, 90, 'cabinet')).toThrow(
      expect.objectContaining(invalid),
    );
  });

  it.each([60, 90, 240])(
    'lets a guest pick %i minutes on the grid',
    (minutes) => {
      expect(lineDuration(hourly, minutes, 'online')).toBe(minutes);
    },
  );

  it.each([30, 75, 270, 100.5])(
    'refuses %i minutes off the grid online',
    (minutes) => {
      expect(() => lineDuration(hourly, minutes, 'online')).toThrow(
        expect.objectContaining(invalid),
      );
    },
  );

  it('lets the cabinet set any multiple of 5 up to a day', () => {
    expect(lineDuration(hourly, 140, 'cabinet')).toBe(140);
    expect(lineDuration(hourly, 1440, 'cabinet')).toBe(1440);
    for (const minutes of [0, 3, 1445])
      expect(() => lineDuration(hourly, minutes, 'cabinet')).toThrow(
        expect.objectContaining(invalid),
      );
  });
});

describe('line interval', () => {
  it('cuts the buffer at the end of the shift', () => {
    expect(lineInterval(22 * HOUR, 120, 10, 24 * HOUR)).toEqual({
      startMs: 22 * HOUR,
      serviceEndMs: 24 * HOUR,
      endMs: 24 * HOUR,
    });
    expect(lineInterval(18 * HOUR, 120, 10, 24 * HOUR).endMs).toBe(
      20 * HOUR + 600_000,
    );
    expect(lineInterval(21 * HOUR + 1_800_000, 120, 60, 24 * HOUR).endMs).toBe(
      24 * HOUR,
    );
  });

  it('keeps the whole buffer without a shift bound', () => {
    expect(lineInterval(22 * HOUR, 120, 10, null).endMs).toBe(
      24 * HOUR + 600_000,
    );
  });
});

describe('chosen durations', () => {
  const lines = new Map<string, ServiceDuration>([
    ['pool', hourly],
    ['cut', fixed],
  ]);

  it('takes one length, checked on the grid', () => {
    expect(
      chosenDurations(lines, [{ key: 'pool', minutes: 90 }], 'online'),
    ).toEqual(new Map([['pool', 90]]));
    expect(chosenDurations(lines, undefined, 'online')).toEqual(new Map());
  });

  it.each([
    [
      'named twice',
      [
        { key: 'pool', minutes: 90 },
        { key: 'pool', minutes: 120 },
      ],
    ],
    ['unknown', [{ key: 'other', minutes: 90 }]],
    ['not hourly', [{ key: 'cut', minutes: 60 }]],
    ['off the grid', [{ key: 'pool', minutes: 75 }]],
  ])('refuses a length %s', (_case, requested) => {
    expect(() => chosenDurations(lines, requested, 'online')).toThrow(
      expect.objectContaining(invalid),
    );
  });

  it('lets the cabinet pick off the grid', () => {
    expect(
      chosenDurations(lines, [{ key: 'pool', minutes: 75 }], 'cabinet').get(
        'pool',
      ),
    ).toBe(75);
  });
});

describe('cabinet duration and line span', () => {
  it.each([5, 115, 1440])('takes %i minutes', (minutes) => {
    expect(cabinetDuration(minutes)).toBe(minutes);
  });

  it.each([0, 7, 1445])('refuses %i minutes', (minutes) => {
    expect(() => cabinetDuration(minutes)).toThrow(
      expect.objectContaining(invalid),
    );
  });

  it('spans the service without the buffer', () => {
    const startAt = new Date('2026-12-16T18:00:00Z');
    expect(lineSpan({ startAt, serviceDuration: 120 })).toEqual({
      startMs: startAt.getTime(),
      endMs: startAt.getTime() + 2 * HOUR,
    });
  });
});
