import { Injectable } from '@nestjs/common';
import {
  EarningChangeReason,
  Prisma,
  StaffEarning,
  StaffEarningSource,
  StaffEarningType,
} from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { SYSTEM_ACTOR } from '../../../domain-events/constants/system-actor.js';
import { CompensationPlanWithRates } from '../../compensation/interfaces/compensation-plan-with-rates.interface.js';
import { StaffCompensationService } from '../../compensation/services/staff-compensation.service.js';
import { EarningPlacementPolicy } from '../../periods/services/earning-placement.policy.js';
import { CommissionTargetCalculator } from '../calculators/commission-target.calculator.js';
import { CommissionSourceLine } from '../interfaces/commission-source-line.interface.js';
import { CommissionSyncCell } from '../interfaces/commission-sync-cell.interface.js';
import { CommissionSyncDifference } from '../interfaces/commission-sync-difference.interface.js';
import { CommissionSyncSource } from '../interfaces/commission-sync-source.interface.js';
import { CommissionSyncTrigger } from '../interfaces/commission-sync-trigger.interface.js';
import { CommissionTarget } from '../interfaces/commission-target.interface.js';
import { StaffEarningWriterService } from './staff-earning-writer.service.js';

/** The source a commission type is earned from. */
const SOURCE_OF: Partial<Record<StaffEarningType, StaffEarningSource>> = {
  [StaffEarningType.SERVICE_COMMISSION]: StaffEarningSource.BOOKING,
  [StaffEarningType.PRODUCT_COMMISSION]: StaffEarningSource.PRODUCT_SALE,
  [StaffEarningType.LOYALTY_SALE_COMMISSION]: StaffEarningSource.LOYALTY_SALE,
  [StaffEarningType.GROUP_SESSION_RATE]: StaffEarningSource.GROUP_SESSION,
  [StaffEarningType.GROUP_ATTENDEE_RATE]: StaffEarningSource.GROUP_SESSION,
};

/**
 * Brings the commission rows of a source (a visit, an order, a group session) to what its lines should earn now
 * (docs/refactoring-plan.md, D1). For every line, master and day the commission belongs to, it
 * writes `target - SUM(rows)` when that is not 0, so a repeated, late or reordered event changes
 * nothing. A row of a closed day goes to an open one (`EarningPlacementPolicy`); the sync never
 * refuses anything.
 *
 * The caller holds the lock of the source and reads the lines in the same transaction.
 */
@Injectable()
export class StaffEarningSyncService {
  constructor(
    private readonly compensation: StaffCompensationService,
    private readonly calculator: CommissionTargetCalculator,
    private readonly placement: EarningPlacementPolicy,
    private readonly writer: StaffEarningWriterService,
  ) {}

  /** Writes the differences; returns them. */
  async syncSource(
    tx: Prisma.TransactionClient,
    source: CommissionSyncSource,
    trigger: CommissionSyncTrigger,
  ): Promise<CommissionSyncDifference[]> {
    return this.run(tx, source, trigger, false);
  }

  /** The differences `syncSource` would write, without writing (the convergence check). */
  async differences(
    tx: Prisma.TransactionClient,
    source: CommissionSyncSource,
  ): Promise<CommissionSyncDifference[]> {
    return this.run(
      tx,
      source,
      {
        eventId: 'dry-run',
        occurredAt: new Date(),
        actor: SYSTEM_ACTOR,
        note: null,
      },
      true,
    );
  }

  private async run(
    tx: Prisma.TransactionClient,
    source: CommissionSyncSource,
    trigger: CommissionSyncTrigger,
    dryRun: boolean,
  ): Promise<CommissionSyncDifference[]> {
    const existing = await this.existingRows(tx, source);
    const rowsByLine = new Map<string, StaffEarning[]>();
    for (const row of existing) {
      const key = row.lineKey!;
      rowsByLine.set(key, [...(rowsByLine.get(key) ?? []), row]);
    }
    // A line the source no longer has (its rows only): it earns nothing now.
    const lines = [...source.lines];
    const known = new Set(lines.map((line) => line.lineKey));
    for (const [lineKey, rows] of rowsByLine)
      if (!known.has(lineKey)) lines.push(this.orphanLine(lineKey, rows));

    const plans = await this.plansOf(tx, lines, rowsByLine);
    const rates = this.ratesOf(lines, rowsByLine);
    const differences: CommissionSyncDifference[] = [];
    for (const line of lines) {
      const rows = rowsByLine.get(line.lineKey) ?? [];
      const plan = line.staffId
        ? (plans.get(`${line.lineKey}|${line.staffId}`) ?? null)
        : null;
      const target = this.calculator.target(
        line,
        plan,
        rates.get(`${line.lineKey}|${line.staffId}`) ?? null,
      );
      for (const cell of this.cells(line, rows, target)) {
        const delta = cell.target.minus(cell.current);
        if (delta.isZero()) continue;
        differences.push({
          lineKey: line.lineKey,
          staffId: cell.staffId,
          type: line.type,
          originalOn: cell.originalOn,
          target: cell.target,
          current: cell.current,
          delta,
        });
        if (dryRun) continue;
        await this.write(
          tx,
          source,
          trigger,
          line,
          rows.length > 0,
          cell,
          delta,
        );
      }
    }
    return differences;
  }

  /** The rows of the source's lines, and any other rows its scope wrote before. */
  private existingRows(
    tx: Prisma.TransactionClient,
    source: CommissionSyncSource,
  ): Promise<StaffEarning[]> {
    return tx.staffEarning.findMany({
      where: {
        locationId: source.locationId,
        lineKey: { not: null },
        OR: [
          { lineKey: { in: source.lines.map((line) => line.lineKey) } },
          scopeWhere(source.scope),
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  /**
   * The plan of each (line, master): the plan of the first commission row of the master on the
   * line, so a plan changed later never rewrites old lines (B12); a master new on the line takes
   * the plan of the line's day.
   */
  private async plansOf(
    tx: Prisma.TransactionClient,
    lines: CommissionSourceLine[],
    rowsByLine: Map<string, StaffEarning[]>,
  ): Promise<Map<string, CompensationPlanWithRates | null>> {
    const fixedPlanIds = new Map<string, string>();
    for (const line of lines) {
      if (!line.active || !line.staffId) continue;
      const first = (rowsByLine.get(line.lineKey) ?? []).find(
        (row) => row.staffId === line.staffId && row.compensationPlanId,
      );
      if (first)
        fixedPlanIds.set(
          `${line.lineKey}|${line.staffId}`,
          first.compensationPlanId!,
        );
    }
    const fixed = await this.compensation.findByIds(
      [...fixedPlanIds.values()],
      tx,
    );
    const plans = new Map<string, CompensationPlanWithRates | null>();
    for (const line of lines) {
      if (!line.active || !line.staffId) continue;
      const key = `${line.lineKey}|${line.staffId}`;
      const planId = fixedPlanIds.get(key);
      plans.set(
        key,
        (planId ? fixed.get(planId) : undefined) ??
          (await this.compensation.resolveForDate(
            line.staffId,
            line.originalOn,
            tx,
          )),
      );
    }
    return plans;
  }

  /** The percent or money rate each master already earns at on a line: of the first row that has one. */
  private ratesOf(
    lines: CommissionSourceLine[],
    rowsByLine: Map<string, StaffEarning[]>,
  ): Map<string, Prisma.Decimal> {
    const rates = new Map<string, Prisma.Decimal>();
    for (const line of lines) {
      if (!line.staffId) continue;
      const rate = (rowsByLine.get(line.lineKey) ?? [])
        .filter((row) => row.staffId === line.staffId)
        .map((row) => row.ratePercent ?? row.rateAmount)
        .find((value) => value != null);
      if (rate) rates.set(`${line.lineKey}|${line.staffId}`, rate);
    }
    return rates;
  }

  /** Every master and day the line has rows for or should earn on, with both sums. */
  private cells(
    line: CommissionSourceLine,
    rows: StaffEarning[],
    target: CommissionTarget | null,
  ): CommissionSyncCell[] {
    const cells = new Map<string, CommissionSyncCell>();
    const cellOf = (
      staffId: string,
      originalOn: string,
    ): CommissionSyncCell => {
      const key = `${staffId}|${originalOn}`;
      let cell = cells.get(key);
      if (!cell) {
        cell = {
          staffId,
          originalOn,
          current: MoneyUtils.decimal(0),
          target: MoneyUtils.decimal(0),
          targetOf: null,
          sample: null,
        };
        cells.set(key, cell);
      }
      return cell;
    };
    for (const row of rows) {
      const cell = cellOf(
        row.staffId,
        TimeUtils.dateOnlyStr(row.correctsEarnedOn ?? row.earnedOn),
      );
      cell.current = cell.current.plus(row.amount);
      cell.sample ??= row;
    }
    if (target) {
      const cell = cellOf(
        target.staffId,
        TimeUtils.dateOnlyStr(line.originalOn),
      );
      cell.target = target.amount;
      cell.targetOf = target;
    }
    return [...cells.values()].sort((left, right) =>
      `${left.originalOn}|${left.staffId}`.localeCompare(
        `${right.originalOn}|${right.staffId}`,
      ),
    );
  }

  private async write(
    tx: Prisma.TransactionClient,
    source: CommissionSyncSource,
    trigger: CommissionSyncTrigger,
    line: CommissionSourceLine,
    correction: boolean,
    cell: CommissionSyncCell,
    delta: Prisma.Decimal,
  ): Promise<void> {
    const originalOn = TimeUtils.dateOnly(cell.originalOn);
    const { earnedOn, correctsEarnedOn } = await this.placement.place(
      tx,
      source.locationId,
      source.timezone,
      originalOn,
      trigger.occurredAt,
    );
    await this.writer.insert(
      {
        locationId: source.locationId,
        staffId: cell.staffId,
        type: line.type,
        source: SOURCE_OF[line.type]!,
        earnedOn,
        correctsEarnedOn,
        amount: delta,
        currency: source.currency,
        baseAmount: cell.targetOf?.base ?? cell.sample?.baseAmount ?? null,
        bonusPaidAmount: cell.targetOf
          ? cell.targetOf.bonusPaidAmount
          : (cell.sample?.bonusPaidAmount ?? null),
        ratePercent:
          cell.targetOf?.ratePercent ?? cell.sample?.ratePercent ?? null,
        rateAmount:
          cell.targetOf?.rateAmount ?? cell.sample?.rateAmount ?? null,
        quantity: cell.targetOf?.quantity ?? cell.sample?.quantity ?? null,
        description: line.description,
        actorId: trigger.actor.id ?? null,
        actorName: trigger.actor.name,
        idempotencyKey: this.writer.idempotencyKey({
          kind: 'sync',
          lineKey: line.lineKey,
          staffId: cell.staffId,
          originalOn: cell.originalOn,
          eventId: trigger.eventId,
        }),
        compensationPlanId:
          cell.targetOf?.planId ?? cell.sample?.compensationPlanId ?? null,
        bookingId: line.refs.bookingId ?? null,
        bookingItemId: line.refs.bookingItemId ?? null,
        orderId: line.refs.orderId ?? null,
        orderItemId: line.refs.orderItemId ?? null,
        groupSessionId: line.refs.groupSessionId ?? null,
        lineKey: line.lineKey,
        changeReason: correction
          ? (trigger.changeReason ?? line.correctionReason)
          : null,
        changeNote: correction ? trigger.note : null,
        sourceEventId: trigger.eventId,
      },
      tx,
    );
  }

  /** A line known only by its rows: it earns nothing now. */
  private orphanLine(
    lineKey: string,
    rows: StaffEarning[],
  ): CommissionSourceLine {
    const last = rows[rows.length - 1];
    return {
      lineKey,
      type: last.type,
      staffId: null,
      active: false,
      originalOn: last.correctsEarnedOn ?? last.earnedOn,
      correctionReason: orphanReason(last.source),
      description: last.description ?? '',
      refs: {
        bookingId: last.bookingId,
        bookingItemId: last.bookingItemId,
        orderId: last.orderId,
        orderItemId: last.orderItemId,
        groupSessionId: last.groupSessionId,
      },
    };
  }
}

/** The rows a source wrote before. */
function scopeWhere(
  scope: CommissionSyncSource['scope'],
): Prisma.StaffEarningWhereInput {
  if ('bookingId' in scope)
    return { bookingId: scope.bookingId, source: StaffEarningSource.BOOKING };
  if ('groupSessionId' in scope)
    return {
      groupSessionId: scope.groupSessionId,
      source: StaffEarningSource.GROUP_SESSION,
    };
  return {
    orderId: scope.orderId,
    source: {
      in: [StaffEarningSource.PRODUCT_SALE, StaffEarningSource.LOYALTY_SALE],
    },
  };
}

function orphanReason(source: StaffEarningSource): EarningChangeReason {
  if (source === StaffEarningSource.BOOKING)
    return EarningChangeReason.VISIT_EDITED;
  if (source === StaffEarningSource.GROUP_SESSION)
    return EarningChangeReason.GROUP_SESSION_CHANGED;
  return EarningChangeReason.SALE_VOIDED;
}
