import { LedgerDifference } from '../../../shared/integrity/interfaces/ledger-difference.interface.js';
import { DomainEventBacklog } from '../../domain-events/interfaces/domain-event-backlog.interface.js';
import { CommissionSyncDifference } from '../../payroll/earnings/interfaces/commission-sync-difference.interface.js';

/** Everything the brand keeps against what it follows from; empty lists and no backlog mean it all adds up. */
export interface HistoryIntegrity {
  backlog: DomainEventBacklog;
  ledger: LedgerDifference[];
  payroll: CommissionSyncDifference[];
}
