import { GroupSession, Prisma } from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { PromoCodeResult } from '../../pricing/engine/interfaces/promo-code-result.interface.js';
import { ManualBookingProductDto } from '../dto/manual-booking-product.dto.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { BookingClientDraft } from './booking-client-draft.interface.js';
import { BookingInsertedHook } from './booking-inserted-hook.type.js';
import { BookingPhoneAdmission } from './booking-phone-admission.interface.js';
import { BookingScheduleRequest } from './booking-schedule-request.interface.js';
import { BookingTraffic } from './booking-traffic.interface.js';
import { ResolvedBookingChannel } from './resolved-booking-channel.interface.js';
import { ResolvedBookingItem } from './resolved-booking-item.interface.js';
import { ScheduledBooking } from './scheduled-booking.interface.js';
import { WaitlistSeat } from './waitlist-seat.interface.js';
import { VisitPaymentPlan } from './visit-payment-plan.interface.js';

/**
 * A new booking prepared outside its transaction (docs/refactoring-plan.md, F4): services,
 * staff, prices and the client read without locks. The transaction re-checks what may have
 * changed through the guards and writes it (BookingCommands).
 */
export interface PreparedBookingCreate {
  locationId: string;
  brandId: string;
  timezone: string;
  currency: string;
  /** Staff booking from the cabinet (MANUAL); online otherwise. */
  internal: boolean;
  client: BookingClientDraft;
  /** Email typed for a picked client without one: saved with the booking. */
  clientEmailToFill: string | null;
  /** The request the staff were assigned by, to pick "any staff" again under the lock. */
  scheduleRequest: BookingScheduleRequest;
  scheduled: ScheduledBooking;
  /** The group session the booking takes seats in; null - a visit by appointment. */
  session: GroupSession | null;
  /** Booked as a permanent member of the series: the membership is held with the seats. */
  seriesMemberId: string | null;
  /** Booked from the waitlist: the guest leaves the line with the seats. */
  waitlist: WaitlistSeat | null;
  /** The cabinet confirmed more people than seats. */
  allowOverbook: boolean;
  attribution: ResolvedBookingChannel;
  traffic: BookingTraffic;
  bundleId: string | null;
  bundleTitle: string | null;
  startAt: Date;
  endAt: Date;
  status: BookingStatus;
  isCustomTime: boolean;
  notifyClient: boolean;
  notes: string | null;
  internalNotes: string | null;
  /** Certificate code the client named, 7 characters, already checked. */
  certificateCode: string | null;
  products: ManualBookingProductDto[];
  /** What the promo code did to the products (null without products). */
  productPromoCode: PromoCodeResult | null;
  canOverridePrice: boolean;
  actor: AuditActor | null;
  /** The creator's staff profile in the location (A6); null online or without one. */
  creatorStaffId: string | null;
  onInserted: BookingInsertedHook | null;
  /** Products to confirm and the payment, after the booking in the same transaction. */
  paymentPlan: VisitPaymentPlan | null;
  /** The limited promotions the items and products use still have room (under their lock). */
  holdLimits: (
    tx: Prisma.TransactionClient,
    items: readonly ResolvedBookingItem[],
  ) => Promise<void>;
  /**
   * Locks the abonements the items use and reads their reserve again: the items priced again
   * when a visit was taken meanwhile, null when they stand; throws when the new price may not
   * be stored.
   */
  holdAbonements: (
    tx: Prisma.TransactionClient,
    scheduled: ScheduledBooking,
  ) => Promise<ResolvedBookingItem[] | null>;
  /** The checks of the prepared team, for a team picked again under the lock. */
  checkTeam: (scheduled: ScheduledBooking) => void;
  /**
   * Online bookings: the phone check. Runs after the slots, so an SMS is never spent on a
   * taken slot; a failure rolls everything back.
   */
  admitPhone:
    ((tx: Prisma.TransactionClient) => Promise<BookingPhoneAdmission>) | null;
}
