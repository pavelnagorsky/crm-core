import { LineTiming } from './line-timing.interface.js';

export interface CalendarRescheduleItem {
  /** The booking item: the visit does not block its own move. */
  id: string;
  serviceId: string;
  staffId: string;
  startAt: Date;
  endAt: Date;
  /**
   * The service and buffer of the line: at a new start its end is laid again (the buffer cut by the shift).
   * Null - a custom time line: it keeps its own length.
   */
  timing: LineTiming | null;
}
