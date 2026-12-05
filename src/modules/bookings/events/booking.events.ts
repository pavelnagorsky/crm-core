import { BookingStatus, ClientNoticeType } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';
import { AbonementReleaseRequest } from '../interfaces/abonement-release-request.interface.js';
import { BookingBefore } from '../interfaces/booking-before.interface.js';
import { UnansweredRequest } from '../interfaces/unanswered-request.interface.js';

/**
 * Facts of a booking. One action publishes one event in its transaction; who did it is the
 * envelope `actor` (`CLIENT` - the client by the link or the booking page). Subject: `BOOKING`.
 */

/** A new booking, online or by staff; `status` PENDING is a request. */
export const BookingCreated = defineDomainEvent<{
  bookingId: string;
  status: BookingStatus;
}>('booking.created');

/** Moved to another time (and maybe masters). */
export const BookingRescheduled = defineDomainEvent<{
  bookingId: string;
  before: BookingBefore;
  /** Services total before the move, decimal string; for the client's price change line. */
  previousServicesTotal: string;
}>('booking.rescheduled');

/**
 * Staff changed services, masters, prices or details without a move. `abonementRelease`: the
 * system took items off an abonement and priced them again (docs/loyalty-stage3-api.md,
 * section 5), with the reason.
 */
export const BookingUpdated = defineDomainEvent<{
  bookingId: string;
  before: BookingBefore;
  abonementRelease?: AbonementReleaseRequest['reason'];
}>('booking.updated');

/** A request confirmed by staff, or the client confirmed the visit by the link (actor CLIENT). */
export const BookingConfirmed = defineDomainEvent<{
  bookingId: string;
  before: BookingBefore;
}>('booking.confirmed');

export const BookingCancelled = defineDomainEvent<{
  bookingId: string;
  before: BookingBefore;
  reason: string | null;
}>('booking.cancelled');

/** A cancelled booking brought back. */
export const BookingRestored = defineDomainEvent<{
  bookingId: string;
  before: BookingBefore;
}>('booking.restored');

export const BookingDeleted = defineDomainEvent<{
  bookingId: string;
  before: BookingBefore;
}>('booking.deleted');

/** Completed by staff, by payment or by the cron after the end. */
export const BookingCompleted = defineDomainEvent<{
  bookingId: string;
}>('booking.completed');

/** Other status changes (no-show and the like), for the journal. */
export const BookingStatusChanged = defineDomainEvent<{
  bookingId: string;
  from: BookingStatus;
  to: BookingStatus;
}>('booking.status-changed');

/** A payment of the visit recorded. */
export const BookingPaid = defineDomainEvent<{
  bookingId: string;
}>('booking.paid');

/**
 * The undo window of a staff change passed: tell the client now (email and SMS by their
 * settings). Published by the bookings cron with the claim of the notice. Actor SYSTEM.
 */
export const BookingClientNoticeDue = defineDomainEvent<{
  bookingId: string;
  notice: ClientNoticeType;
  previousStartAt: string | null;
  previousServicesTotal: string | null;
  cancellationReason: string | null;
}>('booking.client-notice-due');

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
