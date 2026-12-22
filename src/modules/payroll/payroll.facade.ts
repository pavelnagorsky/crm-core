import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CommissionSyncDifference } from './earnings/interfaces/commission-sync-difference.interface.js';
import { CommissionSyncSource } from './earnings/interfaces/commission-sync-source.interface.js';
import { CommissionSyncTrigger } from './earnings/interfaces/commission-sync-trigger.interface.js';
import { EarningPlacement } from './earnings/interfaces/earning-placement.interface.js';
import { StaffEarningSyncService } from './earnings/services/staff-earning-sync.service.js';
import { LockedPayrollRange } from './periods/interfaces/locked-payroll-range.interface.js';
import { EarningPlacementPolicy } from './periods/services/earning-placement.policy.js';
import { PayrollPeriodService } from './periods/services/payroll-period.service.js';
import { StaffCompensationService } from './compensation/services/staff-compensation.service.js';
import { StaffPayrollSummary } from './periods/interfaces/staff-payroll-summary.interface.js';
import { StaffPayrollSummaryService } from './periods/services/staff-payroll-summary.service.js';

/** What other modules may ask of payroll. */
@Injectable()
export class PayrollFacade {
  constructor(
    private readonly sync: StaffEarningSyncService,
    private readonly periods: PayrollPeriodService,
    private readonly placement: EarningPlacementPolicy,
    private readonly compensation: StaffCompensationService,
    private readonly summaries: StaffPayrollSummaryService,
  ) {}

  /** Accrued for [from, to] (location days, both included) and the last paid period of a staff member. */
  staffSummary(
    locationId: string,
    staffId: string,
    from: string,
    to: string,
  ): Promise<StaffPayrollSummary> {
    return this.summaries.summary(locationId, staffId, from, to);
  }

  /** Some staff member of the location has a pay scheme. */
  hasCompensationPlans(locationId: string): Promise<boolean> {
    return this.compensation.hasAnyPlan(locationId);
  }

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

  /**
   * Where a commission row of `originalOn` written at `changedAt` goes: its own day when that is
   * open, else the first open day with `correctsEarnedOn`. Holds the covering periods FOR SHARE.
   */
  place(
    tx: Prisma.TransactionClient,
    locationId: string,
    timezone: string,
    originalOn: Date,
    changedAt: Date,
  ): Promise<EarningPlacement> {
    return this.placement.place(tx, locationId, timezone, originalOn, changedAt);
  }

  /** The member has any earning or payroll result: the card cannot be deleted. */
  async staffHasHistory(staffId: string): Promise<boolean> {
    return this.periods.staffHasHistory(staffId);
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
