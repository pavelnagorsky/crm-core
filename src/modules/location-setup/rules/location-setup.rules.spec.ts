import { PageReadinessKey } from '../enums/page-readiness-key.enum.js';
import { PageReadinessStatus } from '../enums/page-readiness-status.enum.js';
import { SetupRecommendationStatus } from '../enums/setup-recommendation-status.enum.js';
import {
  hasLocationHours,
  isLaunchReady,
  pageReadiness,
  recommendationStatus,
} from './location-setup.rules.js';

const EMPTY_FACTS = {
  hasLogo: false,
  hasPhone: false,
  hasSocial: false,
  hasAddress: false,
  hasMap: false,
  hasCover: false,
  hasDescription: false,
  staffCount: 0,
  staffWithPhotoCount: 0,
  servicesCount: 0,
  servicesWithMediaCount: 0,
};

describe('location setup rules', () => {
  it('launches only with a service, a staff member with a service and shifts', () => {
    const ready = {
      servicesCount: 1,
      staffWithServicesCount: 1,
      scheduleUntil: '2026-12-31',
      resourcesWithServicesCount: 0,
      hasHours: false,
    };
    expect(isLaunchReady(ready)).toBe(true);
    expect(isLaunchReady({ ...ready, servicesCount: 0 })).toBe(false);
    expect(isLaunchReady({ ...ready, staffWithServicesCount: 0 })).toBe(false);
    expect(isLaunchReady({ ...ready, scheduleUntil: null })).toBe(false);
  });

  it('launches a rental location without people and shifts: a resource with a service and location hours', () => {
    const rental = {
      servicesCount: 1,
      staffWithServicesCount: 0,
      scheduleUntil: null,
      resourcesWithServicesCount: 2,
      hasHours: true,
    };
    expect(isLaunchReady(rental)).toBe(true);
    expect(isLaunchReady({ ...rental, hasHours: false })).toBe(false);
    expect(isLaunchReady({ ...rental, resourcesWithServicesCount: 0 })).toBe(false);
  });

  it('counts the week and open special hours as location hours', () => {
    const day = { weekday: 1, openMinute: 600, closeMinute: 1320 };
    expect(hasLocationHours({ week: [day], overrides: [] })).toBe(true);
    expect(hasLocationHours({ week: [], overrides: [] })).toBe(false);
    expect(
      hasLocationHours({
        week: [],
        overrides: [{ dateFrom: '2027-01-12', dateTo: null, days: [day] }],
      }),
    ).toBe(true);
    expect(
      hasLocationHours({
        week: [],
        overrides: [{ dateFrom: '2026-12-31', dateTo: '2027-01-01', days: [] }],
      }),
    ).toBe(false);
  });

  it('shows a done recommendation as done even when dismissed', () => {
    expect(recommendationStatus(true, true)).toBe(
      SetupRecommendationStatus.DONE,
    );
    expect(recommendationStatus(false, true)).toBe(
      SetupRecommendationStatus.DISMISSED,
    );
    expect(recommendationStatus(false, false)).toBe(
      SetupRecommendationStatus.OPEN,
    );
  });

  it('counts the readiness tiles', () => {
    const items = pageReadiness({
      ...EMPTY_FACTS,
      hasLogo: true,
      hasPhone: true,
      hasAddress: true,
      hasMap: true,
      staffCount: 3,
      staffWithPhotoCount: 1,
    });
    const byKey = Object.fromEntries(items.map((entry) => [entry.key, entry]));
    expect(byKey[PageReadinessKey.LOGO]).toMatchObject({
      status: PageReadinessStatus.DONE,
      done: 1,
      total: 1,
    });
    expect(byKey[PageReadinessKey.CONTACTS]).toMatchObject({
      status: PageReadinessStatus.PARTIAL,
      done: 1,
      total: 2,
    });
    expect(byKey[PageReadinessKey.ADDRESS_MAP].status).toBe(
      PageReadinessStatus.DONE,
    );
    expect(byKey[PageReadinessKey.COVER_DESCRIPTION].status).toBe(
      PageReadinessStatus.EMPTY,
    );
    expect(byKey[PageReadinessKey.STAFF_PHOTOS]).toMatchObject({
      status: PageReadinessStatus.PARTIAL,
      done: 1,
      total: 3,
    });
    expect(byKey[PageReadinessKey.SERVICE_MEDIA]).toMatchObject({
      status: PageReadinessStatus.EMPTY,
      total: 0,
    });
  });
});
