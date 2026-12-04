import { Injectable } from '@nestjs/common';
import { Prisma, Review } from '@prisma/client';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { ReviewsImported } from '../events/review.events.js';
import { ReviewImportCompletion } from '../interfaces/review-import-completion.interface.js';
import { reviewAuditChanges } from '../rules/review-audit.rules.js';

interface ReviewAuditInput {
  actor: AuditActor;
  eventType: AuditEvent;
  actionType: AuditActionType;
  /** Null when the review was just created. */
  before: Review | null;
  /** Null when the review was deleted. */
  after: Review | null;
}

@Injectable()
export class ReviewAuditService {
  constructor(private readonly publisher: DomainEventPublisher) {}

  /** Publishes the event with the journal entry of the review change, in the transaction of the change. */
  async publish<TData>(
    tx: Prisma.TransactionClient,
    event: DomainEventType<TData>,
    data: TData,
    { actor, eventType, actionType, before, after }: ReviewAuditInput,
  ): Promise<void> {
    const review = after ?? before;
    if (!review) return;
    const author = [review.authorFirstName, review.authorLastName]
      .filter(Boolean)
      .join(' ');
    await this.publisher.publish(tx, event, {
      locationId: review.locationId,
      actor,
      subject: { type: AuditEntity.REVIEW, id: review.id },
      data,
      audit: {
        entityType: AuditEntity.REVIEW,
        entityId: review.id,
        eventType,
        actionType,
        payload: {
          title: author || '—',
          changes: reviewAuditChanges(before, after),
        },
      },
    });
  }

  async publishImport(
    tx: Prisma.TransactionClient,
    locationId: string,
    { batchId, ...counts }: ReviewImportCompletion,
    actor: AuditActor,
  ): Promise<void> {
    await this.publisher.publish(tx, ReviewsImported, {
      locationId,
      actor,
      subject: { type: AuditEntity.REVIEW, id: batchId },
      data: { batchId, importedCount: counts.importedCount },
      audit: {
        entityType: AuditEntity.REVIEW,
        entityId: batchId,
        eventType: AuditEvent.REVIEW_IMPORT_COMPLETED,
        actionType: AuditActionType.CREATE,
        payload: counts,
      },
    });
  }
}
