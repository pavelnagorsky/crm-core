import { StaffKind } from '@prisma/client';

/** The performer of a visit line. */
export interface BookingLinePerformer {
  staffId: string;
  staffName: string;
  staffKind: StaffKind;
}
