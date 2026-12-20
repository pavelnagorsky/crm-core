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
  it('launches with a service while the location works', () => {
    expect(isLaunchReady({ servicesCount: 1 }, true)).toBe(true);
    expect(isLaunchReady({ servicesCount: 0 }, true)).toBe(false);
    expect(isLaunchReady({ servicesCount: 1 }, false)).toBe(false);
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
