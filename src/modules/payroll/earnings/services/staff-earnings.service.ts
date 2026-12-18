import { HttpStatus, Injectable } from '@nestjs/common';
import {
  PayrollPeriod,
  PayrollPeriodStatus,
  Prisma,
  StaffEarning,
  StaffEarningSource,
  StaffEarningType,
  StaffShift,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/active-business.where.js';
import { stableOrderBy } from '../../../../shared/database/stable-order-by.js';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { PaginatedResult } from '../../../../shared/interfaces/paginated-result.interface.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { AuditPayload } from '../../../audit/interfaces/audit-payload.interface.js';
import { DomainEventType } from '../../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { assertStaffHasPayroll } from '../../../staff/rules/staff-kind.rules.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { CompensationPlanWithRates } from '../../compensation/interfaces/compensation-plan-with-rates.interface.js';
import { EarningCalculator } from '../calculators/earning.calculator.js';
import { PayrollResultCorrected } from '../../events/payroll-period.events.js';
import { StaffEarningAdded } from '../../events/staff-earning.events.js';
import { CreateManualEarningDto } from '../dto/create-manual-earning.dto.js';
import { PayrollPeriodEarningsRequestDto } from '../dto/payroll-period-earnings-request.dto.js';
import { StaffEarningSearchRequestDto } from '../dto/staff-earning-search-request.dto.js';
import { StaffEarningSearchOrderBy } from '../enums/staff-earning-search-order-by.enum.js';
import { EarningPlacementPolicy } from '../../periods/services/earning-placement.policy.js';
import { UncountedStaffEarnings } from '../interfaces/uncounted-staff-earnings.interface.js';
import {
  manualEarningRequestHash,
  periodCorrectionRequestHash,
} from '../rules/earning-request-hash.rules.js';
import { StaffEarningsDayTotal } from '../interfaces/staff-earnings-day-total.interface.js';
import { StaffEarningWriterService } from './staff-earning-writer.service.js';

@Injectable()
export class StaffEarningsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly calculator: EarningCalculator,
    private readonly staffService: StaffService,
    private readonly locationService: LocationService,
    private readonly publisher: DomainEventPublisher,
    private readonly writer: StaffEarningWriterService,
    private readonly placement: EarningPlacementPolicy,
  ) {}

  async createManual(
    locationId: string,
    staffId: string,
    dto: CreateManualEarningDto,
    actor: AuditActor,
  ): Promise<StaffEarning> {
    const staff = await this.staffService.findById(staffId);
    if (staff.locationId !== locationId)
      throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND);
    assertStaffHasPayroll(staff.kind);
    const { timezone, currency } =
      await this.locationService.getLocale(locationId);
    const earnedOnStr =
      dto.earnedOn ?? TimeUtils.zonedDateStr(new Date(), timezone);
    const earnedOn = TimeUtils.dateOnly(earnedOnStr);
    const amount = this.calculator.manualAmount(dto.type, dto.amount);
    const idempotencyKey = this.writer.idempotencyKey({
      kind: 'manual',
      key: dto.idempotencyKey,
    });
    const requestHash = manualEarningRequestHash({
      staffId,
      type: dto.type,
      amount,
      reason: dto.reason,
      earnedOn: dto.earnedOn ?? null,
    });
    return this.db.$transaction(async (tx) => {
      const stored = await this.writer.keyed(
        tx,
        locationId,
        idempotencyKey,
        requestHash,
      );
      if (stored) return stored;
      await this.writer.assertDateUnlocked(locationId, earnedOn, tx);
      const earning = await this.writer.insert(
        {
          locationId,
          staffId,
          type: dto.type,
          source: StaffEarningSource.MANUAL,
          earnedOn,
          amount,
          currency,
          reason: dto.reason,
          actorId: actor.id ?? null,
          actorName: actor.name,
          idempotencyKey,
          requestHash,
        },
        tx,
      );
      await this.publishEarningAudit(
        tx,
        StaffEarningAdded,
        { earningId: earning.id, staffId, type: dto.type },
        locationId,
        staffId,
        AuditEvent.STAFF_EARNING_ADDED,
        actor,
        {
          type: dto.type,
          amount: MoneyUtils.format(amount),
          currency,
          reason: dto.reason,
        },
      );
      return earning;
    });
  }

  async materializeHourly(
    locationId: string,
    currency: string,
    shift: StaffShift,
    plan: CompensationPlanWithRates | null,
    tx?: Prisma.TransactionClient,
  ): Promise<StaffEarning | null> {
    if (!plan || plan.hourlyRate === null) return null;

    const hours = this.calculator.hoursFromShift(
      TimeUtils.timeToMinutes(shift.startTime),
      TimeUtils.timeToMinutes(shift.endTime),
    );
    const amount = this.calculator.hourly(hours, plan.hourlyRate);
    return this.writer.insert(
      {
        locationId,
        staffId: shift.staffId,
        type: StaffEarningType.HOURLY,
        source: StaffEarningSource.SHIFT,
        earnedOn: shift.date,
        amount,
        currency,
        rateAmount: MoneyUtils.decimal(plan.hourlyRate),
        quantity: MoneyUtils.quantize(hours),
        idempotencyKey: this.writer.idempotencyKey({
          kind: 'shift',
          shiftId: shift.id,
        }),
        compensationPlanId: plan.id,
        shiftId: shift.id,
      },
      tx,
    );
  }

  async materializeSalary(
    params: {
      locationId: string;
      staffId: string;
      periodId: string;
      earnedOn: Date;
      currency: string;
      amount: Prisma.Decimal;
      rateAmount: Prisma.Decimal;
      quantity: Prisma.Decimal;
      planId: string | null;
    },
    tx?: Prisma.TransactionClient,
  ): Promise<StaffEarning> {
    return this.writer.insert(
      {
        locationId: params.locationId,
        staffId: params.staffId,
        type: StaffEarningType.FIXED_SALARY,
        source: StaffEarningSource.PAYROLL,
        earnedOn: params.earnedOn,
        amount: params.amount,
        currency: params.currency,
        rateAmount: params.rateAmount,
        quantity: params.quantity,
        idempotencyKey: this.writer.idempotencyKey({
          kind: 'salary',
          periodId: params.periodId,
          staffId: params.staffId,
        }),
        compensationPlanId: params.planId,
      },
      tx,
    );
  }

  async createPeriodCorrection(params: {
    locationId: string;
    staffId: string;
    resultId: string;
    amount: Prisma.Decimal;
    currency: string;
    timezone: string;
    /** The first day after the corrected period, or today when that is later. */
    earnedOn: Date;
    reason: string;
    /** The client idempotency key of the request. */
    key: string;
    actor: AuditActor;
  }): Promise<StaffEarning> {
    const idempotencyKey = this.writer.idempotencyKey({
      kind: 'correction',
      resultId: params.resultId,
      key: params.key,
    });
    const requestHash = periodCorrectionRequestHash({
      resultId: params.resultId,
      amount: params.amount,
      reason: params.reason,
    });
    return this.db.$transaction(async (tx) => {
      const stored = await this.writer.keyed(
        tx,
        params.locationId,
        idempotencyKey,
        requestHash,
      );
      if (stored) return stored;
      // The day may be in a closed period already: the correction goes to the next open day.
      const { earnedOn } = await this.placement.place(
        tx,
        params.locationId,
        params.timezone,
        params.earnedOn,
        new Date(),
      );
      const earning = await this.writer.insert(
        {
          locationId: params.locationId,
          staffId: params.staffId,
          type: StaffEarningType.CORRECTION,
          source: StaffEarningSource.PAYROLL,
          earnedOn,
          amount: params.amount,
          currency: params.currency,
          reason: params.reason,
          actorId: params.actor.id ?? null,
          actorName: params.actor.name,
          idempotencyKey,
          requestHash,
          correctsPayrollResultId: params.resultId,
        },
        tx,
      );
      await this.publishEarningAudit(
        tx,
        PayrollResultCorrected,
        {
          resultId: params.resultId,
          earningId: earning.id,
          staffId: params.staffId,
        },
        params.locationId,
        params.resultId,
        AuditEvent.PAYROLL_CORRECTED,
        params.actor,
        {
          staffId: params.staffId,
          type: StaffEarningType.CORRECTION,
          amount: MoneyUtils.format(params.amount),
          currency: params.currency,
          reason: params.reason,
        },
        AuditEntity.PAYROLL,
      );
      return earning;
    });
  }

  async search(
    locationId: string,
    dto: StaffEarningSearchRequestDto,
  ): Promise<PaginatedResult<StaffEarning>> {
    const where: Prisma.StaffEarningWhereInput = {
      location: ACTIVE_LOCATION_WHERE,
      locationId,
    };
    if (dto.staffId) where.staffId = dto.staffId;
    if (dto.type) where.type = dto.type;
    if (dto.from || dto.to) {
      where.earnedOn = {};
      if (dto.from) where.earnedOn.gte = TimeUtils.dateOnly(dto.from);
      if (dto.to) where.earnedOn.lte = TimeUtils.dateOnly(dto.to);
    }

    const findArgs: Prisma.StaffEarningFindManyArgs = {
      where,
      orderBy: this.earningOrder(dto),
    };
    findArgs.skip = (dto.page - 1) * dto.pageSize;
    findArgs.take = dto.pageSize;

    const [items, totalItems] = await this.db.$transaction([
      this.db.staffEarning.findMany(findArgs),
      this.db.staffEarning.count({ where }),
    ]);
    return { items, totalItems };
  }

  /** The member has any earning, whatever its type or period: the card cannot be deleted. */
  async hasAny(staffId: string): Promise<boolean> {
    return (
      (await this.db.staffEarning.count({ where: { staffId }, take: 1 })) > 0
    );
  }

  /** Earnings of one member per day from `from` to `to`, both included. */
  async dayTotals(
    locationId: string,
    staffId: string,
    from: Date,
    to: Date,
  ): Promise<StaffEarningsDayTotal[]> {
    const rows = await this.db.staffEarning.groupBy({
      by: ['earnedOn'],
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        staffId,
        earnedOn: { gte: from, lte: to },
      },
      _sum: { amount: true },
      _count: { _all: true },
    });
    return rows.map((row) => ({
      day: TimeUtils.dateOnlyStr(row.earnedOn),
      total: row._sum.amount ?? MoneyUtils.decimal(0),
      count: row._count._all,
    }));
  }

  async searchByPeriod(
    periodId: string,
    dto: PayrollPeriodEarningsRequestDto,
  ): Promise<PaginatedResult<StaffEarning>> {
    const where: Prisma.StaffEarningWhereInput = {
      location: ACTIVE_LOCATION_WHERE,
      payrollResult: { periodId },
    };
    if (dto.staffId) where.staffId = dto.staffId;
    if (dto.type) where.type = dto.type;

    const orderBy = this.earningOrder(dto);

    const findArgs: Prisma.StaffEarningFindManyArgs = { where, orderBy };
    findArgs.skip = (dto.page - 1) * dto.pageSize;
    findArgs.take = dto.pageSize;

    const [items, totalItems] = await this.db.$transaction([
      this.db.staffEarning.findMany(findArgs),
      this.db.staffEarning.count({ where }),
    ]);
    return { items, totalItems };
  }

  private earningOrder(
    dto: Pick<PayrollPeriodEarningsRequestDto, 'orderBy' | 'orderDirection'>,
  ): Prisma.StaffEarningOrderByWithRelationInput[] {
    const direction = dto.orderDirection ?? OrderDirection.DESC;
    return stableOrderBy(
      { [dto.orderBy ?? StaffEarningSearchOrderBy.EARNED_ON]: direction },
      direction,
    );
  }

  listUnpaidThrough(
    locationId: string,
    to: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<StaffEarning[]> {
    return this.store(tx).staffEarning.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        earnedOn: { lte: to },
        payrollResultId: null,
      },
      orderBy: [{ staffId: 'asc' }, { earnedOn: 'asc' }],
    });
  }

  /**
   * What a calculated period does not count: rows of its days and currency written after the
   * calculation (a visit changed, a manual earning), per staff member with the name. Empty for
   * other statuses.
   */
  async uncountedByStaff(
    period: PayrollPeriod,
  ): Promise<UncountedStaffEarnings[]> {
    if (period.status !== PayrollPeriodStatus.CALCULATED) return [];
    const groups = await this.db.staffEarning.groupBy({
      by: ['staffId'],
      where: this.uncountedWhere(period),
      _sum: { amount: true },
      orderBy: { staffId: 'asc' },
    });
    const sums = groups.filter((group) => !MoneyUtils.decimal(group._sum.amount).isZero());
    const names = await this.staffService.namesByIds(sums.map((group) => group.staffId));
    return sums.map((group) => ({
      staffId: group.staffId,
      staffName: names.get(group.staffId) ?? null,
      amount: MoneyUtils.decimal(group._sum.amount),
    }));
  }

  /**
   * On approval, in its transaction after the status change: rows of the period's days that its
   * results do not count go to the next open day, as corrections of a closed day go (D2): the day
   * they were dated stays in `correctsEarnedOn`, the reason stays as it was. So the approved period
   * equals its payslips. The period row is held FOR UPDATE: a sync placing a row waits for it and
   * then places the row past the period itself. Returns the moved rows.
   */
  async moveUncounted(
    tx: Prisma.TransactionClient,
    period: PayrollPeriod,
    timezone: string,
  ): Promise<StaffEarning[]> {
    const rows = await tx.staffEarning.findMany({
      where: this.uncountedWhere(period),
      orderBy: [{ earnedOn: 'asc' }, { id: 'asc' }],
    });
    const moved: StaffEarning[] = [];
    for (const row of rows) {
      const placed = await this.placement.place(
        tx,
        period.locationId,
        timezone,
        row.earnedOn,
        row.createdAt,
      );
      moved.push(
        await tx.staffEarning.update({
          where: { id: row.id },
          data: {
            earnedOn: placed.earnedOn,
            correctsEarnedOn: row.correctsEarnedOn ?? placed.correctsEarnedOn,
          },
        }),
      );
    }
    return moved;
  }

  private uncountedWhere(period: PayrollPeriod): Prisma.StaffEarningWhereInput {
    return {
      locationId: period.locationId,
      currency: period.currency,
      earnedOn: { gte: period.startDate, lte: period.endDate },
      payrollResultId: null,
    };
  }

  listByResultIds(resultIds: string[]): Promise<StaffEarning[]> {
    if (resultIds.length === 0) return Promise.resolve([]);
    return this.db.staffEarning.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        payrollResultId: { in: resultIds },
      },
      orderBy: { earnedOn: 'asc' },
    });
  }

  async detachPeriodEarnings(
    periodId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const db = this.store(tx);
    const results = await db.payrollResult.findMany({
      where: { location: ACTIVE_LOCATION_WHERE, periodId },
      select: { id: true },
    });
    const resultIds = results.map((r) => r.id);
    if (resultIds.length === 0) return;
    await db.staffEarning.updateMany({
      where: { payrollResultId: { in: resultIds } },
      data: { payrollResultId: null },
    });
  }

  async deleteDraftPeriodComponents(
    locationId: string,
    periodId: string,
    from: Date,
    to: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    await this.store(tx).staffEarning.deleteMany({
      where: {
        locationId,
        earnedOn: { gte: from, lte: to },
        payrollResultId: null,
        OR: [
          { source: StaffEarningSource.SHIFT, type: StaffEarningType.HOURLY },
          {
            source: StaffEarningSource.PAYROLL,
            type: StaffEarningType.FIXED_SALARY,
            idempotencyKey: {
              startsWith: this.writer.idempotencyKey({
                kind: 'salaryPeriod',
                periodId,
              }),
            },
          },
        ],
      },
    });
  }

  async attachToResult(
    earningIds: string[],
    resultId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    if (earningIds.length === 0) return;
    await this.store(tx).staffEarning.updateMany({
      where: { id: { in: earningIds } },
      data: { payrollResultId: resultId },
    });
  }

  private store(tx?: Prisma.TransactionClient) {
    return tx ?? this.db;
  }

  private async publishEarningAudit<TData>(
    tx: Prisma.TransactionClient,
    type: DomainEventType<TData>,
    data: TData,
    locationId: string,
    entityId: string,
    eventType: AuditEvent,
    actor: AuditActor,
    payload: AuditPayload,
    entityType: AuditEntity = AuditEntity.STAFF,
  ): Promise<void> {
    await this.publisher.publish(tx, type, {
      locationId,
      actor,
      subject: { type: entityType, id: entityId },
      data,
      audit: {
        entityType,
        entityId,
        eventType,
        actionType: AuditActionType.CREATE,
        payload,
      },
    });
  }
}
