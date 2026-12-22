import { Prisma } from '@prisma/client';
import { DomainEventSubject } from './interfaces/domain-event-subject.interface.js';
import { AdvisoryLock } from '../../shared/database/transactions/advisory-lock.js';

/**
 * The standard for subscribers to which order matters: events are delivered at least once and may
 * run side by side, so the handler takes this lock first, in the transaction of its effect, and then
 * syncs to the current state. Handlers of one subject (a booking, a document) run one after another
 * until commit; other subjects are not held up.
 */
export async function withSubjectLock(
  tx: Prisma.TransactionClient,
  subject: DomainEventSubject,
): Promise<void> {
  await AdvisoryLock.xact(tx, 'domain-subject', subject.type, subject.id);
}
