import { DurationMode } from '@prisma/client';
import { ServiceDuration } from '../interfaces/service-duration.interface.js';
import { isServiceDurationValid } from './service-duration.rules.js';

const fixed: ServiceDuration = {
  durationMode: DurationMode.FIXED,
  durationMinutes: 60,
  durationMinMinutes: null,
  durationMaxMinutes: null,
  durationStepMinutes: null,
};
const range: ServiceDuration = {
  durationMode: DurationMode.RANGE,
  durationMinutes: 120,
  durationMinMinutes: 60,
  durationMaxMinutes: 240,
  durationStepMinutes: 30,
};

describe('isServiceDurationValid', () => {
  it('accepts a fixed service without a grid', () => {
    expect(isServiceDurationValid(fixed)).toBe(true);
  });

  it('rejects a fixed service with grid fields', () => {
    expect(isServiceDurationValid({ ...fixed, durationStepMinutes: 30 })).toBe(
      false,
    );
    expect(isServiceDurationValid({ ...fixed, durationMinMinutes: 30 })).toBe(
      false,
    );
  });

  it('accepts a range on its grid', () => {
    expect(isServiceDurationValid(range)).toBe(true);
    expect(isServiceDurationValid({ ...range, durationMinutes: 60 })).toBe(
      true,
    );
    expect(isServiceDurationValid({ ...range, durationMinutes: 240 })).toBe(
      true,
    );
  });

  it('rejects a range with a missing grid field', () => {
    expect(isServiceDurationValid({ ...range, durationMinMinutes: null })).toBe(
      false,
    );
    expect(isServiceDurationValid({ ...range, durationMaxMinutes: null })).toBe(
      false,
    );
    expect(
      isServiceDurationValid({ ...range, durationStepMinutes: null }),
    ).toBe(false);
  });

  it('rejects a step other than 15, 30 or 60', () => {
    expect(isServiceDurationValid({ ...range, durationStepMinutes: 20 })).toBe(
      false,
    );
    expect(isServiceDurationValid({ ...range, durationStepMinutes: 45 })).toBe(
      false,
    );
  });

  it('rejects min that is not a multiple of 5 or not positive', () => {
    expect(
      isServiceDurationValid({
        ...range,
        durationMinMinutes: 62,
        durationMinutes: 122,
      }),
    ).toBe(false);
    expect(isServiceDurationValid({ ...range, durationMinMinutes: 0 })).toBe(
      false,
    );
  });

  it('rejects max above 24 hours', () => {
    expect(
      isServiceDurationValid({
        ...range,
        durationMaxMinutes: 1470,
        durationStepMinutes: 30,
      }),
    ).toBe(false);
  });

  it('rejects a default outside the range or off the grid', () => {
    expect(isServiceDurationValid({ ...range, durationMinutes: 30 })).toBe(
      false,
    );
    expect(isServiceDurationValid({ ...range, durationMinutes: 270 })).toBe(
      false,
    );
    expect(isServiceDurationValid({ ...range, durationMinutes: 100 })).toBe(
      false,
    );
  });

  it('rejects a max that is off the grid', () => {
    expect(isServiceDurationValid({ ...range, durationMaxMinutes: 250 })).toBe(
      false,
    );
  });
});
