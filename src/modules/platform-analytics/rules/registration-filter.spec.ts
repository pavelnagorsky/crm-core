import { AnalyticsMetric } from '../enums/analytics-metric.enum.js';
import { peopleFilter, registrationFilter } from './registration-filter.js';

const range = {
  from: new Date('2026-11-27T21:00:00Z'),
  to: new Date('2026-12-27T21:00:00Z'),
};
const people = { testBrandIds: ['test'], ownerIds: ['owner'] };
const NOW = new Date('2026-12-27T09:00:00Z');
const everyone = {
  admins: false,
  exceptOnlyInBrands: ['test'],
  createdFrom: '2026-11-27T21:00:00.000Z',
  createdTo: '2026-12-27T09:00:00.000Z',
};

describe('registrationFilter', () => {
  it('ends before the next day, or when the numbers were counted', () => {
    expect(registrationFilter(range, ['test'], NOW)).toEqual(everyone);
    expect(
      registrationFilter(range, [], new Date('2027-01-05T00:00:00Z')).createdTo,
    ).toBe('2026-12-27T20:59:59.999Z');
  });
});

describe('peopleFilter', () => {
  it.each([
    [AnalyticsMetric.REGISTRATIONS, undefined, {}],
    [
      AnalyticsMetric.REGISTRATION_SOURCE,
      'NO_DATA',
      { signUpOrigin: 'NO_DATA' },
    ],
    [
      AnalyticsMetric.REGISTRATION_METHOD,
      'GOOGLE',
      { signUpMethodKey: 'GOOGLE' },
    ],
    [
      AnalyticsMetric.JOURNEY_NO_BUSINESS,
      undefined,
      { invited: false, segment: 'NONE', exceptIds: ['owner'] },
    ],
  ])('%s', (metric, bucket, more) => {
    expect(peopleFilter(metric, bucket, range, people, NOW)).toEqual({
      ...everyone,
      ...more,
    });
  });
});
