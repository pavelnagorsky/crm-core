import { BookingPublishBlocker } from '../enums/booking-publish-blocker.enum.js';
import { LocationWorkFacts } from './location-work-facts.interface.js';

/** The openness of one location as the launch screen shows it. */
export interface LocationLaunchFacts extends Pick<
  LocationWorkFacts,
  'hasHours' | 'hasUpcomingSessions'
> {
  /** Why guests cannot book the location online now; null when they can. */
  publishBlocker: BookingPublishBlocker | null;
  /** The one rule of work for publishing and «Запуск филиала» (`hasWork`). */
  hasWork: boolean;
}
