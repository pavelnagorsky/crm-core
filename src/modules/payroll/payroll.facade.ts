import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CommissionSyncDifference } from './earnings/interfaces/commission-sync-difference.interface.js';
import { CommissionSyncSource } from './earnings/interfaces/commission-sync-source.interface.js';
import { CommissionSyncTrigger } from './earnings/interfaces/commission-sync-trigger.interface.js';
import { StaffEarningSyncService } from './earnings/services/staff-earning-sync.service.js';
import { LockedPayrollRange } from './periods/interfaces/locked-payroll-range.interface.js';
import { PayrollPeriodService } from './periods/services/payroll-period.service.js';

/** What other modules may ask of payroll. */
@Injectable()
export class PayrollFacade {
  constructor(
    private readonly sync: StaffEarningSyncService,
    private readonly periods: PayrollPeriodService,
  ) {}

  /**
   * Brings the commission rows of a visit or an order to what its lines earn now; corrections of
   * a closed day go to an open one. The caller holds the lock of the source.
   */
  syncSource(
    tx: Prisma.TransactionClient,
    source: CommissionSyncSource,
    trigger: CommissionSyncTrigger,
  ): Promise<CommissionSyncDifference[]> {
    return this.sync.syncSource(tx, source, trigger);
  }

  /** What `syncSource` would write now; nothing is written. */
  syncDifferences(
    tx: Prisma.TransactionClient,
    source: CommissionSyncSource,
  ): Promise<CommissionSyncDifference[]> {
    return this.sync.differences(tx, source);
  }

  /** Closed (approved or paid) periods of the location that touch [from, to]; read-only. */
  closedRangesFor(
    locationId: string,
    from?: Date,
    to?: Date,
  ): Promise<LockedPayrollRange[]> {
    return this.periods.listLockedRanges(locationId, from, to);
  }
}
