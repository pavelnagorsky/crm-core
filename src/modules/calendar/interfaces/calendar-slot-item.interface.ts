import { LineTiming } from './line-timing.interface.js';

export interface CalendarSlotItem extends LineTiming {
  serviceId: string;
  /** Stage of the line (docs/booking-stages-api.md). */
  stage: number;
  /** People on the line (docs/resources-rental-tech.md, 6): only its price depends on them. */
  people: number;
}
