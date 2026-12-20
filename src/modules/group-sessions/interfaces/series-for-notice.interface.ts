import { GroupSeries } from '@prisma/client';

/** A series with the title of its service and the name of its staff member, for the messages about it. */
export interface SeriesForNotice extends Pick<
  GroupSeries,
  'locationId' | 'weekdays' | 'startMinute' | 'endsOn'
> {
  serviceTitle: string;
  staffName: string;
}
