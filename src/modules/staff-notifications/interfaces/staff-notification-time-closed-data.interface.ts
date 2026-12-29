import { StaffNotificationKind } from '@prisma/client';

/** A master closed or opened their own time. */
export interface StaffNotificationTimeClosedData {
  kind: typeof StaffNotificationKind.TIME_CLOSED;
  /** False: the time is open again. */
  closed: boolean;
  staffName: string;
  /** Instants of the closed time; of a whole series, of its first repeat. */
  startAt: string;
  endAt: string;
  repeating: boolean;
  /** Visits inside the time just closed; 0 when it was opened. */
  bookingCount: number;
}
