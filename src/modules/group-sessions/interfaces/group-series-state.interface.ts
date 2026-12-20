import { GroupSeriesStatus } from '@prisma/client';

/** The rule of a series as an event carries it; days are YYYY-MM-DD. */
export interface GroupSeriesState {
  status: GroupSeriesStatus;
  serviceId: string;
  staffId: string;
  weekdays: number[];
  startMinute: number;
  durationMinutes: number;
  seats: number;
  endsOn: string | null;
}
