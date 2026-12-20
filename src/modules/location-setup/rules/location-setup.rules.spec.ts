import { PageReadinessKey } from '../enums/page-readiness-key.enum.js';
import { PageReadinessStatus } from '../enums/page-readiness-status.enum.js';
import { SetupRecommendationStatus } from '../enums/setup-recommendation-status.enum.js';
import {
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
  bookablePeople: true,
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
      hasUpcomingSessions: false,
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
      hasUpcomingSessions: false,
    };
    expect(isLaunchReady(rental)).toBe(true);
    expect(isLaunchReady({ ...rental, hasHours: false })).toBe(false);
    expect(isLaunchReady({ ...rental, resourcesWithServicesCount: 0 })).toBe(
      false,
    );
  });

  it('launches a studio with classes only: a session ahead replaces shifts', () => {
    const studio = {
      servicesCount: 1,
      staffWithServicesCount: 1,
      scheduleUntil: null,
      resourcesWithServicesCount: 0,
      hasHours: false,
      hasUpcomingSessions: true,
    };
    expect(isLaunchReady(studio)).toBe(true);
    expect(isLaunchReady({ ...studio, hasUpcomingSessions: false })).toBe(
      false,
    );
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

  it('leaves staff photos out where guests do not book people', () => {
    const keys = pageReadiness({
      ...EMPTY_FACTS,
      bookablePeople: false,
      staffCount: 1,
    }).map((entry) => entry.key);
    expect(keys).not.toContain(PageReadinessKey.STAFF_PHOTOS);
    expect(keys).toContain(PageReadinessKey.SERVICE_MEDIA);
  });
});
