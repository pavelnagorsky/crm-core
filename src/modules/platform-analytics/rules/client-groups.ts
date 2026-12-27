import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import {
  NO_DATA,
  OTHER,
  TOP_CITIES,
} from '../constants/analytics.constants.js';
import { AnalyticsLocationsCount } from '../enums/analytics-locations-count.enum.js';
import { AnalyticsTeamSize } from '../enums/analytics-team-size.enum.js';
import { idsBy } from './business-lists.js';

export function teamSizeOf({ staff }: PlatformBusinessRow): AnalyticsTeamSize {
  if (staff.people <= 1) return AnalyticsTeamSize.ONE;
  if (staff.people <= 5) return AnalyticsTeamSize.FROM_2_TO_5;
  if (staff.people <= 10) return AnalyticsTeamSize.FROM_6_TO_10;
  return AnalyticsTeamSize.MORE_THAN_10;
}

export function locationsCountOf({ locations }: PlatformBusinessRow): string {
  if (!locations.length) return NO_DATA;
  return locations.length === 1
    ? AnalyticsLocationsCount.ONE
    : AnalyticsLocationsCount.TWO_OR_MORE;
}

/** The biggest cities, the others together; one city left over is shown by its name. */
export function cityGroups(
  rows: readonly PlatformBusinessRow[],
): Map<string, string[]> {
  const groups = idsBy(rows, ({ city }) => city ?? NO_DATA);
  const cities = [...groups]
    .filter(([key]) => key !== NO_DATA)
    .sort(
      ([a, one], [b, two]) =>
        two.length - one.length || a.localeCompare(b, 'ru'),
    );
  if (cities.length <= TOP_CITIES + 1) return groups;
  const top = new Set(cities.slice(0, TOP_CITIES).map(([key]) => key));
  return idsBy(rows, ({ city }) =>
    city === null ? NO_DATA : top.has(city) ? city : OTHER,
  );
}
