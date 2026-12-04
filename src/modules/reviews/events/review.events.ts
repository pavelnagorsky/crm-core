import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** A client left a review of a visit. Imported reviews do not publish it. Subject: `REVIEW`. */
export const ReviewCreated = defineDomainEvent<{
  reviewId: string;
  bookingId: string | null;
  rating: number;
}>('review.created');
