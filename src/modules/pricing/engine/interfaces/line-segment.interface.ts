import { CalendarDay } from '../compile/interfaces/calendar-day.interface.js';

/**
 * A part of an hourly line inside one local date and between two rule edges
 * (docs/resources-rental-tech.md, 5.2): every rule either covers all of it or none of it.
 */
export interface LineSegment {
  day: CalendarDay;
  /** Local minute of the start; null for a line without a time (no rule covers it). */
  startMinute: number | null;
  /** Real minutes (a day with a clock change keeps the elapsed time). */
  minutes: number;
}
