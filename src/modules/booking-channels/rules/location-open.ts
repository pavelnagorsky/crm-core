import { BookingPublishBlocker } from '../enums/booking-publish-blocker.enum.js';
import { LocationOpennessFacts } from '../interfaces/location-openness-facts.interface.js';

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
  if (!facts.hasShifts) return BookingPublishBlocker.NO_SCHEDULE;
  return null;
}

export function isLocationOpen(facts: LocationOpennessFacts): boolean {
  return publishBlocker(facts) === null;
}
