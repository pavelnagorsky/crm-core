import { ReviewStatus } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** A client left a review of a visit. Imported reviews do not publish it. Subject: `REVIEW`. */
export const ReviewCreated = defineDomainEvent<{
  reviewId: string;
  bookingId: string | null;
  rating: number;
}>('review.created');

/** A client edited the rating or text of a review. Actor CLIENT. */
export const ReviewUpdated = defineDomainEvent<{ reviewId: string }>(
  'review.updated',
);

/** Staff hid a review or published it again. */
export const ReviewVisibilityChanged = defineDomainEvent<{
  reviewId: string;
  status: ReviewStatus;
}>('review.visibility-changed');

/** Staff wrote or changed the reply. */
export const ReviewReplied = defineDomainEvent<{ reviewId: string }>(
  'review.replied',
);

export const ReviewReplyDeleted = defineDomainEvent<{ reviewId: string }>(
  'review.reply-deleted',
);

export const ReviewDeleted = defineDomainEvent<{ reviewId: string }>(
  'review.deleted',
);

/** Reviews of another CRM loaded from a file; one fact for the whole import. Subject: the batch. */
export const ReviewsImported = defineDomainEvent<{
  batchId: string;
  importedCount: number;
}>('review.imported');
