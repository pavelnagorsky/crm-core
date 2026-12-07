import type { AuditLog } from '@prisma/client';

/** Instants in a log read on the clock of its location; a brand log has none, only calendar days. */
export interface AuditLogWithTimezone extends AuditLog {
  timezone: string | null;
}
