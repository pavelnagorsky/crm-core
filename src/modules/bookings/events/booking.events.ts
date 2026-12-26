import { BookingStatus } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { BookingChange } from '../enums/booking-change.enum.js';
import { BookingEventOrigin } from '../enums/booking-event-origin.enum.js';
import { CancellationInitiator } from '../enums/cancellation-initiator.enum.js';
import { AbonementReleaseRequest } from '../interfaces/abonement-release-request.interface.js';
import { BookingAfter } from '../interfaces/booking-after.interface.js';
import { BookingBefore } from '../interfaces/booking-before.interface.js';
import { UnansweredRequest } from '../interfaces/unanswered-request.interface.js';

/**
 * Facts of a booking. One action publishes one event in its transaction; who did it is the
 * envelope `actor` (`CLIENT` - the client by the link or the booking page). Subject: `BOOKING`.
 */

/** A new booking, online or by staff; `status` PENDING is a request. */
export const BookingCreated = defineDomainEvent<{
  bookingId: string;
  /** The booking right after the action: what its initiator saw. */
  after: BookingAfter;
  number?: number;
  status: BookingStatus;
  /** Booked as a permanent member of a series or by the system from the waitlist; absent when a person booked. */
  origin?: BookingEventOrigin;
  /** The system booked a permanent member at the usual price: the abonement paid the session before. */
  abonementRanOut?: true;
}>('booking.created', 2);

/** Moved to another time (and maybe masters); `changed` has TIME and whatever else the edit changed. */
export const BookingRescheduled = defineDomainEvent<{
  bookingId: string;
  /** The booking right after the action: what its initiator saw. */
  after: BookingAfter;
  before: BookingBefore;
  changed: BookingChange[];
  /** Services total before the move, decimal string; for the client's price change line. */
  previousServicesTotal: string;
  /** The booking followed its group session; absent when a person moved it. */
  origin?: BookingEventOrigin;
  /** The client did it in the bot of the salon, which has answered them. */
  viaBot?: true;
  /** The manager's note for the masters whose commission the change corrects. */
  payrollNote?: string | null;
}>('booking.rescheduled', 2);

/**
 * Anything of the booking changed without a move: masters, prices, discounts, abonements, codes,
 * client, contacts, notes, source. Published on every such write, `changed` names what changed.
 * `abonementRelease`: the system took items off an abonement and priced them again
 * (docs/loyalty-stage3-api.md, section 5), with the reason.
 */
export const BookingUpdated = defineDomainEvent<{
  bookingId: string;
  /** The booking right after the action: what its initiator saw. */
  after: BookingAfter;
  before: BookingBefore;
  changed: BookingChange[];
  abonementRelease?: AbonementReleaseRequest['reason'];
  /** The booking followed its group session; absent when a person changed it. */
  origin?: BookingEventOrigin;
  /** The manager's note for the masters whose commission the change corrects. */
  payrollNote?: string | null;
}>('booking.updated', 2);

/** A request confirmed by staff. */
export const BookingConfirmed = defineDomainEvent<{
  bookingId: string;
  /** The booking right after the action: what its initiator saw. */
  after: BookingAfter;
  before: BookingBefore;
  /** The manager's note for the masters whose commission the change corrects. */
  payrollNote?: string | null;
}>('booking.confirmed', 2);

export const BookingCancelled = defineDomainEvent<{
  bookingId: string;
  /** The booking right after the action: what its initiator saw. */
  after: BookingAfter;
  before: BookingBefore;
  reason: string | null;
  /** Who decided to cancel; absent in events published before it was recorded. */
  initiator?: CancellationInitiator;
  /** The session was cancelled or the client left the series; absent for this booking alone. */
  origin?: BookingEventOrigin;
  /** The manager's note for the masters whose commission the change corrects. */
  payrollNote?: string | null;
}>('booking.cancelled', 2);

/** A cancelled booking brought back. */
export const BookingRestored = defineDomainEvent<{
  bookingId: string;
  /** The booking right after the action: what its initiator saw. */
  after: BookingAfter;
  before: BookingBefore;
  /** The manager's note for the masters whose commission the change corrects. */
  payrollNote?: string | null;
}>('booking.restored', 2);

export const BookingDeleted = defineDomainEvent<{
  bookingId: string;
  /** The booking right after the action: what its initiator saw. */
  after: BookingAfter;
  before: BookingBefore;
  /** The manager's note for the masters whose commission the change corrects. */
  payrollNote?: string | null;
}>('booking.deleted', 2);

/** Completed by staff, by payment or by the cron after the end. */
export const BookingCompleted = defineDomainEvent<{
  bookingId: string;
  /** The booking right after the action: what its initiator saw. */
  after: BookingAfter;
  /** The manager's note for the masters whose commission the change corrects. */
  payrollNote?: string | null;
}>('booking.completed', 2);

/** Other status changes (no-show and the like), for the journal. */
export const BookingStatusChanged = defineDomainEvent<{
  bookingId: string;
  /** The booking right after the action: what its initiator saw. */
  after: BookingAfter;
  from: BookingStatus;
  to: BookingStatus;
  /** The manager's note for the masters whose commission the change corrects. */
  payrollNote?: string | null;
}>('booking.status-changed', 2);

/** A payment of the visit recorded. */
export const BookingPaid = defineDomainEvent<{
  bookingId: string;
}>('booking.paid');

/** A completed visit is ready for the review request. Actor SYSTEM. */
export const BookingReviewRequestDue = defineDomainEvent<{
  bookingId: string;
}>('booking.review-request-due');

/**
 * At 22:00 of the location: requests of this location day still PENDING whose start time has
 * passed. One event per location and day, only when there are any. Actor SYSTEM.
 */
export const BookingRequestsUnanswered = defineDomainEvent<{
  /** Location calendar day, `YYYY-MM-DD`. */
  day: string;
  requests: UnansweredRequest[];
}>('booking.requests-unanswered');

/**
 * Every event that changes a visit: its existence, status, time, items, prices or client. A
 * subscriber that syncs to the state of the visit listens to all of them.
 */
export const BOOKING_STATE_EVENTS: readonly DomainEventType<{
  bookingId: string;
}>[] = [
  BookingCreated,
  BookingUpdated,
  BookingRescheduled,
  BookingConfirmed,
  BookingCompleted,
  BookingRestored,
  BookingStatusChanged,
  BookingCancelled,
  BookingDeleted,
];
