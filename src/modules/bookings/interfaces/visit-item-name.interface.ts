import { StaffKind } from '@prisma/client';

/** A service of a visit with the names fixed on it. */
export interface VisitItemName {
  serviceId: string;
  serviceTitle: string;
  staffId: string;
  staffName: string;
  staffKind: StaffKind;
}
