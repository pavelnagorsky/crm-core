import { StaffKind, StaffStatus } from '@prisma/client';

/** What the schedule rule needs to know about a performer. */
export interface WorkShiftStaff {
  id: string;
  kind: StaffKind;
  status: StaffStatus;
}
