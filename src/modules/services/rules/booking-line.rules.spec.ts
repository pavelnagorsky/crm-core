import { DurationMode } from '@prisma/client';
import { LineDurationChannel } from '../enums/line-duration-channel.enum.js';
import { ServiceDuration } from '../interfaces/service-duration.interface.js';
import {
  assertPeopleAllowed,
  cabinetDuration,
  chosenDurations,
  lineDuration,
} from './booking-line.rules.js';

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

describe('line duration', () => {
  it('keeps the catalog length when nothing is asked', () => {
    expect(lineDuration(fixed, undefined, LineDurationChannel.ONLINE)).toBe(60);
    expect(lineDuration(hourly, null, LineDurationChannel.CABINET)).toBe(120);
  });

  it('takes only the catalog length of a fixed service', () => {
    expect(lineDuration(fixed, 60, LineDurationChannel.CABINET)).toBe(60);
    expect(() => lineDuration(fixed, 90, LineDurationChannel.CABINET)).toThrow(
      expect.objectContaining(invalid),
    );
  });

  it.each([60, 90, 240])(
    'lets a guest pick %i minutes on the grid',
    (minutes) => {
      expect(lineDuration(hourly, minutes, LineDurationChannel.ONLINE)).toBe(minutes);
    },
  );

  it.each([30, 75, 270, 100.5])(
    'refuses %i minutes off the grid online',
    (minutes) => {
      expect(() => lineDuration(hourly, minutes, LineDurationChannel.ONLINE)).toThrow(
        expect.objectContaining(invalid),
      );
    },
  );

  it('lets the cabinet set any multiple of 5 up to a day', () => {
    expect(lineDuration(hourly, 140, LineDurationChannel.CABINET)).toBe(140);
    expect(lineDuration(hourly, 1440, LineDurationChannel.CABINET)).toBe(1440);
    for (const minutes of [0, 3, 1445])
      expect(() => lineDuration(hourly, minutes, LineDurationChannel.CABINET)).toThrow(
        expect.objectContaining(invalid),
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
      chosenDurations(lines, [{ key: 'pool', minutes: 90 }], LineDurationChannel.ONLINE),
    ).toEqual(new Map([['pool', 90]]));
    expect(chosenDurations(lines, undefined, LineDurationChannel.ONLINE)).toEqual(new Map());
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
    expect(() => chosenDurations(lines, requested, LineDurationChannel.ONLINE)).toThrow(
      expect.objectContaining(invalid),
    );
  });

  it('lets the cabinet pick off the grid', () => {
    expect(
      chosenDurations(lines, [{ key: 'pool', minutes: 75 }], LineDurationChannel.CABINET).get(
        'pool',
      ),
    ).toBe(75);
  });
});

describe('cabinet duration', () => {
  it.each([5, 115, 1440])('takes %i minutes', (minutes) => {
    expect(cabinetDuration(minutes)).toBe(minutes);
  });

  it.each([0, 7, 1445])('refuses %i minutes', (minutes) => {
    expect(() => cabinetDuration(minutes)).toThrow(
      expect.objectContaining(invalid),
    );
  });
});

describe('people on a line', () => {
  const invalidPeople = expect.objectContaining({
    errorCode: 'BOOKING_PEOPLE_INVALID',
  });

  it('takes 1..peopleMax, and 1 on a service without guests', () => {
    expect(() => assertPeopleAllowed(8, 8)).not.toThrow();
    expect(() => assertPeopleAllowed(1, null)).not.toThrow();
    expect(() => assertPeopleAllowed(9, 8)).toThrow(invalidPeople);
    expect(() => assertPeopleAllowed(2, null)).toThrow(invalidPeople);
    expect(() => assertPeopleAllowed(0, 8)).toThrow(invalidPeople);
  });
});
