import { StaffKind } from '@prisma/client';

/** A staff column of the calendar: a person or a resource. */
export interface StaffColumn {
  id: string;
  kind: StaffKind;
}
