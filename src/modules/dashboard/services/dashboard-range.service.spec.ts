import { BadRequestException } from '@nestjs/common';
import { LocationService } from '../../location/services/location.service.js';
import { DashboardRangeDto } from '../dto/dashboard-range.dto.js';
import { DashboardPeriod } from '../enums/dashboard-period.enum.js';
import { SeriesGranularity } from '../enums/series-granularity.enum.js';
import { AnalyticsDataSinceService } from './analytics-data-since.service.js';
import { DashboardRangeService } from './dashboard-range.service.js';

/** Data long before every period of these tests. */
const HISTORY = {
  firstActivity: vi.fn().mockResolvedValue(new Date('2000-01-01T00:00:00.000Z')),
} as unknown as AnalyticsDataSinceService;

function service(timezone = 'UTC'): DashboardRangeService {
  const businessService = {
    getLocale: vi.fn().mockResolvedValue({ timezone, currency: 'USD' }),
  } as unknown as LocationService;
  return new DashboardRangeService(businessService, HISTORY);
}

function range(
  partial: Partial<DashboardRangeDto> & Pick<DashboardRangeDto, 'period'>,
): DashboardRangeDto {
  return partial as DashboardRangeDto;
}

describe('DashboardRangeService granularity', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('buckets a year-to-date period by month', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-26T15:00:00.000Z'));

    const resolved = await service().resolve(
      'biz',
      range({ period: DashboardPeriod.YTD }),
    );

    expect(resolved.granularity).toBe(SeriesGranularity.MONTH);
  });

  it('keeps year-to-date monthly at the start of the year', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-10T15:00:00.000Z'));

    const resolved = await service().resolve(
      'biz',
      range({ period: DashboardPeriod.YTD }),
    );

    expect(resolved.granularity).toBe(SeriesGranularity.MONTH);
  });

  it('buckets a custom calendar year by month', async () => {
    const resolved = await service().resolve(
      'biz',
      range({
        period: DashboardPeriod.CUSTOM,
        from: '2025-01-01',
        to: '2025-12-31',
      }),
    );

    expect(resolved.granularity).toBe(SeriesGranularity.MONTH);
  });

  it('keeps a multi-month custom range weekly when it is no longer than a quarter', async () => {
    const resolved = await service().resolve(
      'biz',
      range({
        period: DashboardPeriod.CUSTOM,
        from: '2026-01-01',
        to: '2026-03-01',
      }),
    );

    expect(resolved.granularity).toBe(SeriesGranularity.WEEK);
  });

  it('buckets a rolling quarter by week', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-26T15:00:00.000Z'));

    const resolved = await service().resolve(
      'biz',
      range({ period: DashboardPeriod.LAST_3M }),
    );

    expect(resolved.granularity).toBe(SeriesGranularity.WEEK);
  });

  it('buckets periods longer than a quarter by month', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-26T15:00:00.000Z'));

    const sixMonths = await service().resolve(
      'biz',
      range({ period: DashboardPeriod.LAST_6M }),
    );
    const year = await service().resolve(
      'biz',
      range({ period: DashboardPeriod.LAST_1Y }),
    );

    expect(sixMonths.granularity).toBe(SeriesGranularity.MONTH);
    expect(year.granularity).toBe(SeriesGranularity.MONTH);
  });

  it('buckets a custom range just past a quarter by month', async () => {
    const resolved = await service().resolve(
      'biz',
      range({
        period: DashboardPeriod.CUSTOM,
        from: '2026-01-01',
        to: '2026-04-05',
      }),
    );

    expect(resolved.granularity).toBe(SeriesGranularity.MONTH);
  });

  it('lets an explicit groupBy override the year default', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-26T15:00:00.000Z'));

    const resolved = await service().resolve(
      'biz',
      range({ period: DashboardPeriod.YTD, groupBy: SeriesGranularity.WEEK }),
    );

    expect(resolved.granularity).toBe(SeriesGranularity.WEEK);
  });
});

describe('DashboardRangeService rolling month periods', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('covers the three calendar months ending with today', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-26T15:00:00.000Z'));

    const resolved = await service().resolve(
      'biz',
      range({ period: DashboardPeriod.LAST_3M }),
    );

    expect(resolved.from.toISOString()).toBe('2026-06-27T00:00:00.000Z');
    expect(resolved.to.toISOString()).toBe('2026-09-27T00:00:00.000Z');
  });

  it('covers the six calendar months ending with today', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-26T15:00:00.000Z'));

    const resolved = await service().resolve(
      'biz',
      range({ period: DashboardPeriod.LAST_6M }),
    );

    expect(resolved.from.toISOString()).toBe('2026-03-27T00:00:00.000Z');
    expect(resolved.to.toISOString()).toBe('2026-09-27T00:00:00.000Z');
  });

  it('covers the twelve calendar months ending with today', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-26T15:00:00.000Z'));

    const resolved = await service().resolve(
      'biz',
      range({ period: DashboardPeriod.LAST_1Y }),
    );

    expect(resolved.from.toISOString()).toBe('2025-09-27T00:00:00.000Z');
    expect(resolved.to.toISOString()).toBe('2026-09-27T00:00:00.000Z');
  });

  it('clamps the start date when the month N months back is shorter', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-31T15:00:00.000Z'));

    const resolved = await service().resolve(
      'biz',
      range({ period: DashboardPeriod.LAST_3M }),
    );

    expect(resolved.from.toISOString()).toBe('2026-03-01T00:00:00.000Z');
    expect(resolved.to.toISOString()).toBe('2026-06-01T00:00:00.000Z');
  });

  it('compares against the immediately preceding window of the same length', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-26T15:00:00.000Z'));

    const resolved = await service().resolve(
      'biz',
      range({ period: DashboardPeriod.LAST_3M }),
    );

    expect(resolved.previousTo.toISOString()).toBe(resolved.from.toISOString());
    expect(resolved.to.getTime() - resolved.from.getTime()).toBe(
      resolved.previousTo.getTime() - resolved.previousFrom.getTime(),
    );
  });
});

describe('DashboardRangeService brand scope', () => {
  const mixedLocations = {
    listByBrand: vi.fn().mockResolvedValue([
      { id: 'location-1', timezone: 'Europe/Minsk', currency: 'BYN' },
      { id: 'location-2', timezone: 'Europe/Warsaw', currency: 'PLN' },
    ]),
  } as unknown as LocationService;

  it('checks locale compatibility only within selected locations', async () => {
    const resolved = await new DashboardRangeService(mixedLocations, HISTORY).resolveForBrand('brand-1', range({ period: DashboardPeriod.LAST_7D }), [
      'location-2',
    ]);
    expect(resolved.locationIds).toEqual(['location-2']);
    expect(resolved.currency).toBe('PLN');
    expect(resolved.timezone).toBe('Europe/Warsaw');
  });

  it.each([
    { locationIds: [] },
    { locationIds: ['foreign-location'] },
    { locationIds: ['location-1', 'foreign-location'] },
  ])(
    'rejects empty or unavailable selections: $locationIds',
    async ({ locationIds }) => {
      await expect(
        new DashboardRangeService(mixedLocations, HISTORY).resolveForBrand(
          'brand-1',
          range({ period: DashboardPeriod.LAST_7D }),
          locationIds,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  it('does not combine currencies even with an explicit reporting timezone', async () => {
    await expect(
      new DashboardRangeService(mixedLocations, HISTORY).resolveForBrand(
        'brand-1',
        range({ period: DashboardPeriod.LAST_7D, timezone: 'UTC' }),
      ),
    ).rejects.toMatchObject({ errorCode: 'ANALYTICS_MIXED_LOCATION_LOCALES' });
  });

  it('rejects a brand without active locations', async () => {
    const locations = {
      listByBrand: vi.fn().mockResolvedValue([]),
    } as unknown as LocationService;
    await expect(
      new DashboardRangeService(locations, HISTORY).resolveForBrand(
        'brand-1',
        range({ period: DashboardPeriod.LAST_7D }),
      ),
    ).rejects.toMatchObject({ errorCode: 'ANALYTICS_BRAND_HAS_NO_LOCATIONS' });
  });

  it('returns all location ids when brand locales are compatible', async () => {
    const locationService = {
      listByBrand: vi.fn().mockResolvedValue([
        { id: 'location-1', timezone: 'Europe/Minsk', currency: 'BYN' },
        { id: 'location-2', timezone: 'Europe/Minsk', currency: 'BYN' },
      ]),
    } as unknown as LocationService;
    const resolved = await new DashboardRangeService(locationService, HISTORY).resolveForBrand('brand-1', range({ period: DashboardPeriod.LAST_7D }));

    expect(resolved.locationIds).toEqual(['location-1', 'location-2']);
    expect(resolved.timezone).toBe('Europe/Minsk');
    expect(resolved.currency).toBe('BYN');
  });

  it('requires an explicit timezone for a multi-timezone brand', async () => {
    const locationService = {
      listByBrand: vi.fn().mockResolvedValue([
        { id: 'location-1', timezone: 'Europe/Minsk', currency: 'USD' },
        { id: 'location-2', timezone: 'Europe/Warsaw', currency: 'USD' },
      ]),
    } as unknown as LocationService;
    const dashboardRange = new DashboardRangeService(locationService, HISTORY);

    await expect(
      dashboardRange.resolveForBrand(
        'brand-1',
        range({ period: DashboardPeriod.LAST_7D }),
      ),
    ).rejects.toMatchObject({
      errorCode: 'ANALYTICS_MIXED_LOCATION_LOCALES',
    });

    const resolved = await dashboardRange.resolveForBrand(
      'brand-1',
      range({
        period: DashboardPeriod.LAST_7D,
        timezone: 'UTC',
      }),
    );
    expect(resolved.timezone).toBe('UTC');
  });
});

describe('DashboardRangeService custom period', () => {
  it('reads inclusive calendar days in the location timezone', async () => {
    const resolved = await service('America/New_York').resolve(
      'biz',
      range({
        period: DashboardPeriod.CUSTOM,
        from: '2026-11-01',
        to: '2026-11-30',
      }),
    );

    // 2026-11-01 00:00 is still EDT (-04:00); 2026-12-01 00:00 is EST (-05:00).
    expect(resolved.from.toISOString()).toBe('2026-11-01T04:00:00.000Z');
    expect(resolved.to.toISOString()).toBe('2026-12-01T05:00:00.000Z');
    expect(resolved.timezone).toBe('America/New_York');
  });

  it('keeps a single day on that day west of UTC', async () => {
    const resolved = await service('America/New_York').resolve(
      'biz',
      range({
        period: DashboardPeriod.CUSTOM,
        from: '2026-11-11',
        to: '2026-11-11',
      }),
    );

    expect(resolved.from.toISOString()).toBe('2026-11-11T05:00:00.000Z');
    expect(resolved.to.toISOString()).toBe('2026-11-12T05:00:00.000Z');
  });

  it('rejects a range that ends before it starts', async () => {
    await expect(
      service().resolve(
        'biz',
        range({
          period: DashboardPeriod.CUSTOM,
          from: '2026-11-02',
          to: '2026-11-01',
        }),
      ),
    ).rejects.toMatchObject({ errorCode: 'DASHBOARD_CUSTOM_RANGE_INVALID' });
  });
});

describe('DashboardRangeService data since', () => {
  const locations = {
    getLocale: vi.fn().mockResolvedValue({ timezone: 'Europe/Minsk', currency: 'BYN' }),
  } as unknown as LocationService;
  const since = (first: string | null) =>
    new DashboardRangeService(locations, {
      firstActivity: vi.fn().mockResolvedValue(first ? new Date(first) : null),
    } as unknown as AnalyticsDataSinceService);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T12:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('starts a period on the first day with data and does not compare', async () => {
    // 3 December 08:30 in Minsk: the day starts at 3 December 00:00 Minsk.
    const resolved = await since('2026-12-03T05:30:00.000Z').resolve(
      'location-1',
      range({ period: DashboardPeriod.LAST_30D }),
    );
    expect(resolved.from.toISOString()).toBe('2026-12-02T21:00:00.000Z');
    expect(resolved.dataSince?.toISOString()).toBe('2026-12-02T21:00:00.000Z');
    expect(resolved.granularity).toBe(SeriesGranularity.DAY);
    expect(resolved.previousHasData).toBe(false);
    expect(resolved.compareWithPrevious).toBe(false);
  });

  it('keeps a year view in days while there are few days of data', async () => {
    const resolved = await since('2026-12-11T09:00:00.000Z').resolve(
      'location-1',
      range({ period: DashboardPeriod.YTD }),
    );
    expect(resolved.from.toISOString()).toBe('2026-12-10T21:00:00.000Z');
    expect(resolved.granularity).toBe(SeriesGranularity.DAY);
  });

  it('compares once the previous period has data', async () => {
    const resolved = await since('2026-11-01T09:00:00.000Z').resolve(
      'location-1',
      range({ period: DashboardPeriod.LAST_7D }),
    );
    expect(resolved.from.toISOString()).toBe('2026-12-05T21:00:00.000Z');
    expect(resolved.previousHasData).toBe(true);
    expect(resolved.compareWithPrevious).toBe(true);
  });

  it('keeps the request when comparison is off by choice', async () => {
    const resolved = await since('2026-11-01T09:00:00.000Z').resolve(
      'location-1',
      range({ period: DashboardPeriod.LAST_7D, compareWithPrevious: false }),
    );
    expect(resolved.previousHasData).toBe(true);
    expect(resolved.compareWithPrevious).toBe(false);
  });

  it('leaves a period without data as it is and never compares', async () => {
    const resolved = await since(null).resolve(
      'location-1',
      range({ period: DashboardPeriod.LAST_7D }),
    );
    expect(resolved.from.toISOString()).toBe('2026-12-05T21:00:00.000Z');
    expect(resolved.dataSince).toBeNull();
    expect(resolved.compareWithPrevious).toBe(false);
  });

  it('leaves a period that ends before the data as it is', async () => {
    const resolved = await since('2026-12-10T09:00:00.000Z').resolve(
      'location-1',
      range({ period: DashboardPeriod.CUSTOM, from: '2026-11-01', to: '2026-11-30' }),
    );
    expect(resolved.from.toISOString()).toBe('2026-10-31T21:00:00.000Z');
    expect(resolved.compareWithPrevious).toBe(false);
  });
});
