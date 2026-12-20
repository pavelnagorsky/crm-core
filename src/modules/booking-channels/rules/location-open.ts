import { BookingPublishBlocker } from '../enums/booking-publish-blocker.enum.js';
import { LocationOpennessFacts } from '../interfaces/location-openness-facts.interface.js';
import { LocationWorkFacts } from '../interfaces/location-work-facts.interface.js';

/**
 * The location works from today on: someone has a shift, a bookable resource has location hours, or
 * a group session is ahead (a studio with classes only has no shifts). The one rule of publishing
 * and «Запуск филиала» (docs/companies-groups-tech.md, 4.2).
 */
export function hasWork(work: LocationWorkFacts): boolean {
  return (
    work.hasShifts ||
    work.hasUpcomingSessions ||
    (work.hasBookableResources && work.hasHours)
  );
}

/**
 * The first reason guests cannot book the location online now, in the order the publish check
 * meets them; null when it is open. The one rule of publishing, the location lists of network
 * channels and the launch screen.
 */
export function publishBlocker(
  facts: LocationOpennessFacts,
): BookingPublishBlocker | null {
  if (facts.closed) return BookingPublishBlocker.CLOSED;
  if (!facts.hasBookableServices) return BookingPublishBlocker.NO_SERVICES;
  if (!hasWork(facts.work)) return BookingPublishBlocker.NO_SCHEDULE;
  return null;
}

export function isLocationOpen(facts: LocationOpennessFacts): boolean {
  return publishBlocker(facts) === null;
}
