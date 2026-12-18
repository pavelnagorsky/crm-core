import { StaffKind } from '@prisma/client';
import { BookingServiceSnapshot } from './booking-service-snapshot.interface.js';

/** A service the edit adds, with the staff member who performs it; `durationMinutes` is the chosen length. */
export interface ComposedAddition {
  service: BookingServiceSnapshot;
  staffId: string;
  staffName: string;
  staffKind: StaffKind;
  /** Guests on the line (docs/resources-rental-tech.md, 6). */
  people: number;
  /** A saved stage the line joins («+ Ещё стол»): it starts with that stage; null - a new stage after the last. */
  stage: number | null;
}
