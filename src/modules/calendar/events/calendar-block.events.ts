import { defineDomainEvent } from '../../domain-events/define-domain-event.js';
import { CalendarBlockEventData } from '../interfaces/calendar-block-event-data.interface.js';

/** Facts of a calendar block (time off, break). Subject: `CALENDAR`, the block. */

export const CalendarBlockCreated = defineDomainEvent<CalendarBlockEventData>(
  'calendar-block.created',
);

export const CalendarBlockUpdated = defineDomainEvent<CalendarBlockEventData>(
  'calendar-block.updated',
);

export const CalendarBlockMoved = defineDomainEvent<CalendarBlockEventData>(
  'calendar-block.moved',
);

export const CalendarBlockDeleted = defineDomainEvent<CalendarBlockEventData>(
  'calendar-block.deleted',
);
