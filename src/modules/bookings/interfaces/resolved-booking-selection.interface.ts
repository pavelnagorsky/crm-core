import { GroupSession } from '@prisma/client';
import { BookingLineSnapshot } from './booking-line-snapshot.interface.js';

export interface ResolvedBookingSelection {
  /** Lines in booking order, each with its stage. */
  services: BookingLineSnapshot[];
  bundleId: string | null;
  bundleTitle: string | null;
  /** The group session the one line is for; null - a visit by appointment. */
  session: GroupSession | null;
}
