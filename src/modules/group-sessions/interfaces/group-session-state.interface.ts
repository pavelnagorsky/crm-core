import { GroupSessionStatus } from '@prisma/client';

/** A session as an event carries it; instants are ISO strings. */
export interface GroupSessionState {
  status: GroupSessionStatus;
  serviceId: string;
  staffId: string;
  startAt: string;
  endAt: string;
  seats: number;
  seriesId: string | null;
}
