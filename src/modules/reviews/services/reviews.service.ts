import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, ReviewStatus, StaffKind } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { PrismaErrorCode } from '../../../shared/database/prisma-error-codes.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { ReviewCreated, ReviewUpdated } from '../events/review.events.js';
import { ReviewListFilter } from '../interfaces/review-list-filter.interface.js';
import { ReviewPage } from '../interfaces/review-page.interface.js';
import { ReviewWithStaff } from '../interfaces/review-with-staff.interface.js';
import { ReviewableBooking } from '../interfaces/reviewable-booking.interface.js';
import { SubmitReviewInput } from '../interfaces/submit-review-input.interface.js';
import { SubmitReviewResult } from '../interfaces/submit-review-result.interface.js';
import { reviewChangeEvent } from '../rules/review-audit.rules.js';
import { reviewedStaff } from '../rules/review-staff.rules.js';
import { reviewOrderBy } from '../rules/review-order.rules.js';
import { assertBookingReviewable } from '../rules/review-eligibility.rules.js';
import {
  authorSnapshot,
  clientAuditActor,
} from '../rules/review-author.rules.js';
import { ReviewAggregatesService } from './review-aggregates.service.js';

@Injectable()
export class ReviewsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly aggregates: ReviewAggregatesService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  findByBookingId(bookingId: string): Promise<ReviewWithStaff | null> {
    return this.db.review.findUnique({
      where: { bookingId },
      include: { staff: true },
    });
  }

  async findReviewedBookingIds(
    bookingIds: readonly string[],
  ): Promise<Set<string>> {
    if (bookingIds.length === 0) return new Set();
    const reviews = await this.db.review.findMany({
      where: { bookingId: { in: [...bookingIds] } },
      select: { bookingId: true },
    });
    return new Set(reviews.flatMap((review) => review.bookingId ?? []));
  }

  /** 404 for a resource (a table, a room): it has no reviews. */
  async assertStaffIsReviewable(
    locationId: string,
    staffId: string,
  ): Promise<void> {
    const resource = await this.db.staff.findFirst({
      where: { id: staffId, locationId, kind: StaffKind.RESOURCE },
      select: { id: true },
    });
    if (resource) throw new NotFoundException('Reviews not found');
  }

  /** Published reviews only, newest first unless another order is asked. */
  async listPublished(
    locationId: string,
    filter: ReviewListFilter,
  ): Promise<ReviewPage> {
    const where: Prisma.ReviewWhereInput = {
      locationId,
      status: ReviewStatus.PUBLISHED,
      ...(filter.rating !== undefined && { rating: filter.rating }),
      ...(filter.staffId && { staff: { some: { staffId: filter.staffId } } }),
    };
    const [items, totalItems] = await Promise.all([
      this.db.review.findMany({
        where,
        orderBy: reviewOrderBy(filter.orderBy, filter.orderDirection),
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
        include: { staff: true },
      }),
      this.db.review.count({ where }),
    ]);
    return { items, totalItems };
  }

  /**
   * One review per visit: the first call creates it and snapshots the author and the masters
   * of the visit, later calls only edit rating and text.
   */
  async submitForBooking(
    booking: ReviewableBooking,
    input: SubmitReviewInput,
    reviewsEnabled: boolean,
  ): Promise<SubmitReviewResult> {
    assertBookingReviewable(booking, reviewsEnabled);

    const existing = await this.findByBookingId(booking.id);
    const actor = clientAuditActor(booking);
    const result = existing
      ? await this.edit(existing, input, actor)
      : await this.createOrEdit(booking, input, actor);

    if (result.changed)
      await this.aggregates.invalidateLocation(booking.locationId);
    return { review: result.review, created: result.before == null };
  }

  private async createOrEdit(
    booking: ReviewableBooking,
    input: SubmitReviewInput,
    actor: AuditActor,
  ) {
    try {
      const review = await this.db.$transaction(async (tx) => {
        const created = await tx.review.create({
          data: {
            locationId: booking.locationId,
            bookingId: booking.id,
            clientId: booking.clientId,
            rating: input.rating,
            text: input.text,
            authorFirstName: authorSnapshot(booking.clientFirstName),
            authorLastName: authorSnapshot(booking.clientLastName),
            reviewedAt: new Date(),
            staff: {
              create: reviewedStaff(booking.items),
            },
          },
          include: { staff: true },
        });
        await this.publisher.publish(
          tx,
          ReviewCreated,
          reviewChangeEvent(
            {
              reviewId: created.id,
              bookingId: created.bookingId,
              rating: created.rating,
            },
            {
              actor,
              eventType: AuditEvent.REVIEW_CREATED,
              actionType: AuditActionType.CREATE,
              before: null,
              after: created,
            },
          ),
        );
        return created;
      });
      return { review, before: null, changed: true };
    } catch (error) {
      if (
        (error as { code?: string })?.code !==
        PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION
      )
        throw error;
      // A concurrent request created the review first: apply this one as an edit.
      const existing = await this.findByBookingId(booking.id);
      if (!existing) throw error;
      return this.edit(existing, input, actor);
    }
  }

  private async edit(
    before: ReviewWithStaff,
    input: SubmitReviewInput,
    actor: AuditActor,
  ) {
    if (before.rating === input.rating && before.text === input.text)
      return { review: before, before, changed: false };
    const review = await this.db.$transaction(async (tx) => {
      const updated = await tx.review.update({
        where: { id: before.id },
        data: { rating: input.rating, text: input.text },
        include: { staff: true },
      });
      await this.publisher.publish(
        tx,
        ReviewUpdated,
        reviewChangeEvent(
          { reviewId: updated.id },
          {
            actor,
            eventType: AuditEvent.REVIEW_UPDATED,
            actionType: AuditActionType.MODIFY,
            before,
            after: updated,
          },
        ),
      );
      return updated;
    });
    return { review, before, changed: true };
  }
}
