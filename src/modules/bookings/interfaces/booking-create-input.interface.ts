import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { ManualCreateBookingDto } from '../dto/manual-create-booking.dto.js';
import { PublicCreateBookingDto } from '../dto/public-create-booking.dto.js';
import { BookingInsertedHook } from './booking-inserted-hook.type.js';
import { BookingTraffic } from './booking-traffic.interface.js';
import { ResolvedBookingChannel } from './resolved-booking-channel.interface.js';
import { WaitlistSeat } from './waitlist-seat.interface.js';
import { TrustedBookingGuest } from './trusted-booking-guest.interface.js';
import { VisitPaymentPlan } from './visit-payment-plan.interface.js';

/** What a create request brings besides its body. */
export interface BookingCreateInput {
  attribution: ResolvedBookingChannel;
  traffic: BookingTraffic;
  /** Staff creating the booking in the cabinet; null online (the guest books themselves). */
  actor: AuditActor | null;
  dto: PublicCreateBookingDto | ManualCreateBookingDto;
  /** A master booking for themselves (booking.own:write): one of the services is theirs. */
  ownStaffId?: string;
  /** Booked as a permanent member of the series of the session. */
  seriesMemberId?: string;
  /** A guest of the waitlist: the contacts, the channel and the phone check come from the entry. */
  waitlist?: WaitlistSeat;
  paymentPlan: VisitPaymentPlan | null;
  canOverridePrice: boolean;
  ip: string;
  phoneToken?: string;
  /** The phone is confirmed already, the client may be known by a link. */
  trusted?: TrustedBookingGuest;
  onInserted?: BookingInsertedHook;
  /** Only shows what would be written: the total is not agreed to yet. */
  isDraft?: boolean;
}
