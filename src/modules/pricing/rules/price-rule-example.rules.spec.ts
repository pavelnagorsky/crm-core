import { DurationMode } from '@prisma/client';
import { exampleDuration } from './price-rule-example.rules.js';

const HOURLY = {
  durationMode: DurationMode.RANGE,
  durationMinutes: 60,
  durationMinMinutes: 60,
  durationMaxMinutes: 180,
  durationStepMinutes: 30,
};
const FIXED = {
  durationMode: DurationMode.FIXED,
  durationMinutes: 60,
  durationMinMinutes: null,
  durationMaxMinutes: null,
  durationStepMinutes: null,
};

describe('exampleDuration', () => {
  it('takes the usual length without a length condition', () => {
    expect(exampleDuration(HOURLY, null)).toBe(60);
    expect(exampleDuration(FIXED, null)).toBe(60);
  });

  it('takes the first length of the grid the condition allows', () => {
    expect(exampleDuration(HOURLY, 60)).toBe(60);
    expect(exampleDuration(HOURLY, 100)).toBe(120);
    expect(exampleDuration(HOURLY, 180)).toBe(180);
  });

  it('has no example for a service that is never that long', () => {
    expect(exampleDuration(HOURLY, 181)).toBeNull();
    expect(exampleDuration(FIXED, 90)).toBeNull();
  });
});
