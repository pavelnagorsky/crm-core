import { AnyStaffRule, GroupSession } from '@prisma/client';
import { StaffAssignment } from '../../calendar/interfaces/staff-assignment.interface.js';
import { QuoteContext } from '../../pricing/engine/interfaces/quote-context.interface.js';
import { PricingSession } from '../../pricing/session/pricing-session.js';
import { ManualBookingItemDto } from '../dto/manual-booking-item.dto.js';
import { BookingLineSnapshot } from './booking-line-snapshot.interface.js';

export interface BookingScheduleRequest {
  locationId: string;
  /** Bundle the services come from, in the bundle item order; null for separate services. */
  bundleId: string | null;
  /** Lines in booking order with their stages: lines of one stage start together. */
  services: BookingLineSnapshot[];
  /**
   * Prices of the request (STORE when the items are stored with their prices, PREVIEW for a
   * preview): one book ranks the staff and quotes the visit, so they cannot disagree.
   */
  pricing: PricingSession;
  startAt: Date;
  /** The group session of the one line: its staff member and time, nobody is picked. */
  session?: GroupSession | null;
  requestedStaffId?: string;
  staffAssignments?: StaffAssignment[];
  timezone: string;
  /** The requested item of each service, by index; none for bundle lines. */
  manualItems: readonly (ManualBookingItemDto | undefined)[];
  customEndAt: Date | null;
  /** Assign qualified staff even when busy or off shift; free staff are still preferred. */
  allowConflicts?: boolean;
  /** Public booking: only staff shown in online booking can be assigned or requested. */
  onlineOnly?: boolean;
  /** Staff member ranked first for every service they can take, after free over busy. */
  preferredStaffId?: string;
  /** Per item (services order): the staff member the guest saw with the slot, ranked first for that item. */
  preferredStaffIds?: string[];
  /** Location rule that orders the candidates of "any staff" (Location.anyStaffRule). */
  staffRule: AnyStaffRule;
  /**
   * Promotions and the client discount (docs/pricing-stage4-api.md) from the session; null -
   * none.
   */
  pricingContext: QuoteContext | null;
}
