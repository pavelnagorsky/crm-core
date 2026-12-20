import { LocationWorkFacts } from './location-work-facts.interface.js';

/** Facts of an active location that decide whether guests can book it online now. */
export interface LocationOpennessFacts {
  /** `bookingVisibility = PRIVATE`. */
  closed: boolean;
  hasBookableServices: boolean;
  work: LocationWorkFacts;
}
