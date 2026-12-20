import { CalendarEvent } from '@prisma/client';

export type CalendarEventWithCancellations = CalendarEvent & {
  cancelledOccurrences: { occurrenceDate: Date }[];
};

/** `label`: what takes the time, by name (a service, the title of a block), for messages to staff. */
export type Interval = { start: number; end: number; label?: string | null };

export type EventTimes = { date: string; startHHmm: string; endHHmm: string };
