import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventAudit } from '../../domain-events/interfaces/domain-event-audit.interface.js';

export interface SessionCancellation {
  actor: AuditActor;
  reason: string | null;
  /** Cancelled together with the rest of the series: one message per client, not per session. */
  withSeries: boolean;
  /**
   * The rule no longer has these days: they give them up, so a rule that gets them back makes
   * sessions on them again. A session cancelled by a person keeps its day for good.
   */
  freeDay: boolean;
  /** The journal entry, on the first session. */
  audit: DomainEventAudit | null;
  now: Date;
}
