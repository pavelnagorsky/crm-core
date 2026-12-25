import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditActor } from '../audit/interfaces/audit-actor.interface.js';
import { ImportedReview } from './interfaces/imported-review.interface.js';
import { BookingReviewState } from './interfaces/booking-review-state.interface.js';
import { ReviewImportCompletion } from './interfaces/review-import-completion.interface.js';
import { ReviewLocationOverview } from './interfaces/review-location-overview.interface.js';
import { ReviewStaffSummary } from './interfaces/review-staff-summary.interface.js';
import { ReviewWithStaff } from './interfaces/review-with-staff.interface.js';
import { UnansweredReviewOverview } from './interfaces/unanswered-review-overview.interface.js';
import { ReviewableBooking } from './interfaces/reviewable-booking.interface.js';
import { SubmitReviewInput } from './interfaces/submit-review-input.interface.js';
import { SubmitReviewResult } from './interfaces/submit-review-result.interface.js';
import { ReviewSearchRequestDto } from './dto/review-search-request.dto.js';
import { ReviewPage } from './interfaces/review-page.interface.js';
import { ReviewWithVisit } from './interfaces/review-with-visit.interface.js';
import { ReviewAggregatesService } from './services/review-aggregates.service.js';
import { ReviewModerationService } from './services/review-moderation.service.js';
import { ReviewImportStoreService } from './services/review-import-store.service.js';
import { isBookingReviewable } from './rules/review-eligibility.rules.js';
import { ReviewsService } from './services/reviews.service.js';

/** Public API of the reviews domain for other modules. */
@Injectable()
export class ReviewsFacade {
  constructor(
    private readonly reviews: ReviewsService,
    private readonly aggregates: ReviewAggregatesService,
    private readonly importStore: ReviewImportStoreService,
    private readonly moderation: ReviewModerationService,
  ) {}

  /** The staff list of reviews of a location: filters, order and a page, hidden ones included. */
  search(
    locationId: string,
    dto: ReviewSearchRequestDto,
  ): Promise<ReviewPage<ReviewWithVisit>> {
    return this.moderation.search(locationId, dto);
  }

  /** The review waiting for its first reply; fails as `saveFirstReply` would when there is one. */
  findUnanswered(locationId: string, id: string): Promise<ReviewWithStaff> {
    return this.moderation.findUnanswered(locationId, id);
  }

  /**
   * The reply of an AI agent: saved only while the review has none, REVIEW_ALREADY_REPLIED otherwise; the same text
   * again is the saved reply. The cabinet route (`PUT reviews/:id/reply`) replaces a reply.
   */
  saveFirstReply(
    locationId: string,
    id: string,
    text: string,
    actor: AuditActor,
  ): Promise<ReviewWithVisit> {
    return this.moderation.saveFirstReply(locationId, id, text, actor);
  }

  submitForBooking(
    booking: ReviewableBooking,
    input: SubmitReviewInput,
    reviewsEnabled: boolean,
  ): Promise<SubmitReviewResult> {
    return this.reviews.submitForBooking(booking, input, reviewsEnabled);
  }

  async getBookingReviewState(
    booking: ReviewableBooking,
    reviewsEnabled: boolean,
  ): Promise<BookingReviewState> {
    return {
      canReview: isBookingReviewable(booking, reviewsEnabled),
      review: await this.reviews.findByBookingId(booking.id),
    };
  }

  /** The review of a visit for the staff panel, hidden ones included. */
  findForBooking(bookingId: string): Promise<ReviewWithStaff | null> {
    return this.reviews.findByBookingId(bookingId);
  }

  /** Ids among `bookingIds` that already have a review. */
  findReviewedBookingIds(
    bookingIds: readonly string[],
    tx?: Prisma.TransactionClient,
  ): Promise<Set<string>> {
    return this.reviews.findReviewedBookingIds(bookingIds, tx);
  }

  getLocationOverview(locationId: string): Promise<ReviewLocationOverview> {
    return this.aggregates.getLocationOverview(locationId);
  }

  unanswered(locationId: string): Promise<UnansweredReviewOverview> {
    return this.aggregates.unanswered(locationId);
  }

  /** Inserts one batch of imported reviews; returns how many were new. */
  insertImportedBatch(
    locationId: string,
    batchId: string,
    reviews: readonly ImportedReview[],
  ): Promise<number> {
    return this.importStore.insertBatch(locationId, batchId, reviews);
  }

  completeImport(
    locationId: string,
    completion: ReviewImportCompletion,
    actor: AuditActor,
  ): Promise<void> {
    return this.importStore.complete(locationId, completion, actor);
  }

  staffHasReviews(staffId: string): Promise<boolean> {
    return this.aggregates.staffHasReviews(staffId);
  }

  getStaffSummaries(
    locationId: string,
    staffIds: readonly string[],
  ): Promise<Map<string, ReviewStaffSummary>> {
    return this.aggregates.getStaffSummaries(locationId, staffIds);
  }
}
