import { PageReadinessKey } from '../enums/page-readiness-key.enum.js';
import { PageReadinessStatus } from '../enums/page-readiness-status.enum.js';
import { SetupRecommendationLevel } from '../enums/setup-recommendation-level.enum.js';
import { SetupRecommendationStatus } from '../enums/setup-recommendation-status.enum.js';
import { SetupRecommendation } from '../enums/setup-recommendation.enum.js';
import { LaunchStepFacts } from '../interfaces/launch-step-facts.interface.js';
import { PageReadinessFacts } from '../interfaces/page-readiness-facts.interface.js';
import { PageReadinessItem } from '../interfaces/page-readiness-item.interface.js';

/** Brand recommendations are decided once for every location of the brand. */
export const RECOMMENDATION_LEVEL: Record<
  SetupRecommendation,
  SetupRecommendationLevel
> = {
  [SetupRecommendation.SMS_REMINDERS]: SetupRecommendationLevel.LOCATION,
  [SetupRecommendation.CLIENT_IMPORT]: SetupRecommendationLevel.BRAND,
  [SetupRecommendation.TEAM_ACCESS]: SetupRecommendationLevel.BRAND,
  [SetupRecommendation.PRODUCTS]: SetupRecommendationLevel.BRAND,
  [SetupRecommendation.LOYALTY]: SetupRecommendationLevel.BRAND,
  [SetupRecommendation.PAYROLL]: SetupRecommendationLevel.LOCATION,
};

/**
 * The steps before the first booking: a service and someone to do it who works - a person with a service and shifts,
 * a resource with a service while the location has hours, or a group session ahead. Rental and classes need no shifts.
 */
export function isLaunchReady(steps: LaunchStepFacts): boolean {
  if (steps.servicesCount === 0) return false;
  const peopleWork =
    steps.staffWithServicesCount > 0 && steps.scheduleUntil !== null;
  const resourcesWork = steps.resourcesWithServicesCount > 0 && steps.hasHours;
  return peopleWork || resourcesWork || steps.hasUpcomingSessions;
}

/** Done wins: a recommendation done after a dismissal shows as done. */
export function recommendationStatus(
  done: boolean,
  dismissed: boolean,
): SetupRecommendationStatus {
  if (done) return SetupRecommendationStatus.DONE;
  if (dismissed) return SetupRecommendationStatus.DISMISSED;
  return SetupRecommendationStatus.OPEN;
}

/** What guests see on the booking page. Staff photos only where guests book people. */
export function pageReadiness(facts: PageReadinessFacts): PageReadinessItem[] {
  return [
    item(PageReadinessKey.LOGO, [facts.hasLogo]),
    item(PageReadinessKey.CONTACTS, [facts.hasPhone, facts.hasSocial]),
    item(PageReadinessKey.ADDRESS_MAP, [facts.hasAddress, facts.hasMap]),
    item(PageReadinessKey.COVER_DESCRIPTION, [
      facts.hasCover,
      facts.hasDescription,
    ]),
    ...(facts.bookablePeople
      ? [
          counted(
            PageReadinessKey.STAFF_PHOTOS,
            facts.staffWithPhotoCount,
            facts.staffCount,
          ),
        ]
      : []),
    counted(
      PageReadinessKey.SERVICE_MEDIA,
      facts.servicesWithMediaCount,
      facts.servicesCount,
    ),
  ];
}

function item(key: PageReadinessKey, parts: boolean[]): PageReadinessItem {
  return counted(key, parts.filter(Boolean).length, parts.length);
}

function counted(
  key: PageReadinessKey,
  done: number,
  total: number,
): PageReadinessItem {
  const status =
    done === 0
      ? PageReadinessStatus.EMPTY
      : done >= total
        ? PageReadinessStatus.DONE
        : PageReadinessStatus.PARTIAL;
  return { key, status, done, total };
}
