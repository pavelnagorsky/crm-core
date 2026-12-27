import { PlatformUserFilter } from '../../platform-users/interfaces/platform-user-filter.interface.js';
import { PlatformUserSegment } from '../../platform-users/enums/platform-user-segment.enum.js';
import { INVITED } from '../constants/analytics.constants.js';
import { AnalyticsMetric } from '../enums/analytics-metric.enum.js';
import { AnalyticsDays } from '../interfaces/analytics-days.interface.js';
import { AnalyticsRegistrations } from '../interfaces/analytics-registrations.interface.js';

/**
 * Everyone who registered in the days: without administrators and people of test businesses only. `knownAt` leaves out who
 * came after the numbers were counted.
 */
export function registrationFilter(
  { from, to }: Pick<AnalyticsDays, 'from' | 'to'>,
  testBrandIds: string[],
  knownAt: Date,
): PlatformUserFilter {
  // The filter includes its end, the days do not.
  const last = new Date(Math.min(to.getTime() - 1, knownAt.getTime()));
  return {
    admins: false,
    exceptOnlyInBrands: testBrandIds,
    createdFrom: from.toISOString(),
    createdTo: last.toISOString(),
  };
}

/** Came by themselves and neither own a business nor work in one; `ownerIds` had one and deleted it. */
export const withoutBusinessFilter = (
  everyone: PlatformUserFilter,
  ownerIds: string[],
): PlatformUserFilter => ({
  ...everyone,
  invited: false,
  segment: PlatformUserSegment.NONE,
  exceptIds: ownerIds,
});

/** The people behind a number of the growth tab. */
export function peopleFilter(
  metric: AnalyticsMetric,
  bucket: string | undefined,
  range: Pick<AnalyticsDays, 'from' | 'to'>,
  { testBrandIds, ownerIds }: AnalyticsRegistrations,
  knownAt: Date,
): PlatformUserFilter {
  const everyone = registrationFilter(range, testBrandIds, knownAt);
  switch (metric) {
    case AnalyticsMetric.REGISTRATION_SOURCE:
      return { ...everyone, signUpOrigin: bucket };
    case AnalyticsMetric.REGISTRATION_METHOD:
      return { ...everyone, signUpMethodKey: bucket };
    case AnalyticsMetric.JOURNEY_NO_BUSINESS:
      return withoutBusinessFilter(everyone, ownerIds);
    default:
      return everyone;
  }
}

/** The invited of a breakdown by source. */
export const invitedOf = (
  counts: readonly { key: string; count: number }[],
): number => counts.find(({ key }) => key === INVITED)?.count ?? 0;
