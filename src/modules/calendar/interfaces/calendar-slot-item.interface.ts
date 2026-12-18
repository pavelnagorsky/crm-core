import { LineTiming } from './line-timing.interface.js';

export interface CalendarSlotItem extends LineTiming {
  serviceId: string;
  /** Stage of the line (docs/booking-stages-api.md). */
  stage: number;
}
