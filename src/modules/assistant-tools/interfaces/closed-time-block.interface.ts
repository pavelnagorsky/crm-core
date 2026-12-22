import { CalendarEventItemDto } from '../../calendar/dto/calendar-event-item.dto.js';

/** Closed time as the calendar shows it on a day, with the day it ends: a one-time block may span several days. */
export interface ClosedTimeBlock {
  /** The calendar block: `date` and `startTime` of its first day, `endTime` of its last day. */
  block: CalendarEventItemDto;
  /** `YYYY-MM-DD` of the last day; equals `block.date` for a block of one day and for every repeat. */
  lastDay: string;
}
