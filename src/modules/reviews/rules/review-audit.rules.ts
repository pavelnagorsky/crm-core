import { Review } from '@prisma/client';
import { REVIEW_AUDIT_FIELDS } from '../fields/review.fields.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventInput } from '../../domain-events/interfaces/domain-event-input.interface.js';
import { ReviewAuditInput } from '../interfaces/review-audit-input.interface.js';
import { ReviewImportCompletion } from '../interfaces/review-import-completion.interface.js';
import { AuditFieldChange } from '../../audit/interfaces/audit-field-change.interface.js';
import {
  auditSnapshot,
  auditSnapshotChanges,
} from '../../audit/utils/audit-snapshot.js';

const FIELD_KEYS = REVIEW_AUDIT_FIELDS.map(
  (field) => field.key,
) as (keyof Review & string)[];

const snapshot = (review: Review | null) =>
  review
    ? auditSnapshot(review, FIELD_KEYS)
    : Object.fromEntries(FIELD_KEYS.map((key) => [key, null]));

/** `before` null means creation, `after` null means deletion. */
export function reviewAuditChanges(
  before: Review | null,
  after: Review | null,
): AuditFieldChange[] {
  return auditSnapshotChanges(snapshot(before), snapshot(after));
}

/** Event input with the journal entry of a review change, for `DomainEventPublisher.publish`. */
export function reviewChangeEvent<TData>(
  data: TData,
  { actor, eventType, actionType, before, after }: ReviewAuditInput,
): DomainEventInput<TData> {
  const review = after ?? before;
  if (!review) throw new Error('A review change needs a review');
  const author = [review.authorFirstName, review.authorLastName]
    .filter(Boolean)
    .join(' ');
  return {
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
        title: author || '-',
        changes: reviewAuditChanges(before, after),
      },
    },
  };
}

/** Event input with the single journal entry of a finished review import. */
export function reviewImportEvent(
  locationId: string,
  { batchId, ...counts }: ReviewImportCompletion,
  actor: AuditActor,
): DomainEventInput<{ batchId: string; importedCount: number }> {
  return {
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
  };
}
