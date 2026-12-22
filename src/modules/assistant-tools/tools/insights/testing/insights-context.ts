import {
  AiAccessLevel,
  AiConnectionKind,
  BusinessRole,
  Location,
  UserRole,
} from '@prisma/client';
import { AnalyticsKpiDto } from '../../../../dashboard/dto/analytics-kpi.dto.js';
import { MetricUnit } from '../../../../dashboard/enums/metric-unit.enum.js';
import { SeriesGranularity } from '../../../../dashboard/enums/series-granularity.enum.js';
import { ResolvedRange } from '../../../../dashboard/interfaces/resolved-range.interface.js';
import { authorizeTestToken } from '../../../../auth/testing/factories/token-payload.factory.js';
import { narrowClaims } from '../../../../oauth-server/utils/narrow-claims.js';
import { ToolPeriod } from '../../../enums/tool-period.enum.js';
import { ToolRunContext } from '../../../interfaces/tool-run-context.interface.js';
import { CabinetLinks } from '../cabinet-links.js';
import { ReportRequest } from '../interfaces/report-request.interface.js';

export const BRAND = '00000000-0000-4000-8000-0000000000b1';
export const LOC_1 = '00000000-0000-4000-8000-000000000001';
export const LOC_2 = '00000000-0000-4000-8000-000000000002';
export const LOC_3 = '00000000-0000-4000-8000-000000000003';

/** Tuesday 22 December 2026, 13:00 in Minsk. */
export const NOW = new Date('2026-12-22T10:00:00Z');

export function testLocation(id = LOC_1, name = 'Локон'): Location {
  return {
    id,
    name,
    brandId: BRAND,
    timezone: 'Europe/Minsk',
    currency: 'BYN',
  } as Location;
}

/**
 * A BRAND connection of a person with these roles per location, narrowed as the OAuth server narrows it. `connected`
 * defaults to every location of `roles`.
 */
export function insightsContext(
  roles: Record<string, BusinessRole> = { [LOC_1]: BusinessRole.OWNER },
  connected: string[] = Object.keys(roles),
  location: Location | undefined = testLocation(connected[0]),
  level: AiAccessLevel = AiAccessLevel.READ,
): ToolRunContext {
  const user = authorizeTestToken({
    sub: 'user-1',
    role: UserRole.USER,
    brandMemberships: [],
    locationMemberships: Object.entries(roles).map(([locationId, role]) => ({
      locationId,
      brandId: BRAND,
      role,
    })),
  });
  return {
    user: narrowClaims(user, {
      brandId: BRAND,
      locationIds: connected,
      level,
    }),
    connectionId: 'conn-1',
    kind: AiConnectionKind.BRAND,
    level,
    clientName: 'Claude',
    brandId: BRAND,
    locationIds: connected,
    now: NOW,
    location,
  };
}

export function testLinks(): CabinetLinks {
  return new CabinetLinks({
    get: () => ({ domain: 'https://klendo.by' }),
  } as never);
}

/** A report request of the location for 1-30 November 2026. */
export function novemberRequest(ctx = insightsContext()): ReportRequest {
  return {
    location: ctx.location ?? testLocation(),
    word: ToolPeriod.LAST_MONTH,
    period: {
      from: '2026-11-01',
      toExclusive: '2026-12-01',
      unfinished: false,
      cut: false,
    },
    ctx,
  };
}

/** The resolved range of 1-30 November 2026 in Minsk, compared with 2-31 October. */
export function novemberRange(
  overrides: Partial<ResolvedRange> = {},
): ResolvedRange {
  return {
    from: new Date('2026-10-31T21:00:00Z'),
    to: new Date('2026-11-30T21:00:00Z'),
    previousFrom: new Date('2026-10-01T21:00:00Z'),
    previousTo: new Date('2026-10-31T21:00:00Z'),
    granularity: SeriesGranularity.DAY,
    timezone: 'Europe/Minsk',
    currency: 'BYN',
    compareWithPrevious: true,
    dataSince: new Date('2026-03-02T21:00:00Z'),
    previousHasData: true,
    ...overrides,
  };
}

/** One cabinet number: `previous` null when the period is not compared. */
export function kpi(
  value: number,
  previous: number | null = null,
  unit: MetricUnit = MetricUnit.COUNT,
): AnalyticsKpiDto {
  return {
    unit,
    value,
    previous,
    deltaPct: previous
      ? +(((value - previous) / previous) * 100).toFixed(1)
      : null,
    higherIsBetter: true,
    points: [],
    previousPoints: [],
  };
}

/** Answer text with ordinary spaces: `Intl` groups digits with no-break spaces. */
export function plain(text: string): string {
  return text.replace(/[\u00a0\u202f]/g, ' ');
}

/** The context without brand-wide (`G:`) grants: no client:read, booking rights in the locations stay. */
export function withoutClientRead(ctx: ToolRunContext): ToolRunContext {
  const permissions = Object.fromEntries(
    Object.entries(ctx.user.permissions ?? {}).filter(
      ([key]) => !key.startsWith('G:'),
    ),
  );
  return { ...ctx, user: { ...ctx.user, permissions } };
}
