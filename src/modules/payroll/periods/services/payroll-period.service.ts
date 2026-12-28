import { HttpStatus, Injectable } from '@nestjs/common';
import {
  PayrollPeriod,
  PayrollPeriodStatus,
  PayrollResult,
  Prisma,
  Staff,
  StaffEarning,
} from '@prisma/client';
import { actionNow } from '../../../../shared/time/action-clock.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { stableOrderBy } from '../../../../shared/database/pagination/stable-order-by.js';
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
import { UncountedStaffEarnings } from '../../earnings/interfaces/uncounted-staff-earnings.interface.js';
import { StaffEarningsService } from '../../earnings/services/staff-earnings.service.js';
import {
  PayrollPeriodApproved,
  PayrollPeriodCalculated,
  PayrollPeriodCreated,
  PayrollPeriodDeleted,
  PayrollPeriodPaid,
} from '../../events/payroll-period.events.js';
import { CreatePayrollCorrectionDto } from '../dto/create-payroll-correction.dto.js';
import { CreatePayrollPeriodDto } from '../dto/create-payroll-period.dto.js';
import { PayrollPeriodSearchRequestDto } from '../dto/payroll-period-search-request.dto.js';
import { PayrollPeriodSearchOrderBy } from '../enums/payroll-period-search-order-by.enum.js';
import { LockedPayrollRange } from '../interfaces/locked-payroll-range.interface.js';
import { PayrollPeriodWithResults } from '../interfaces/payroll-period-with-results.interface.js';
import { StaffLastPaidPayroll } from '../interfaces/staff-last-paid-payroll.interface.js';
import { StaffPayrollResultRow } from '../interfaces/staff-payroll-result-row.interface.js';
import { lockedPeriodWhere } from '../utils/locked-period.js';
import { PayrollCalculationService } from './payroll-calculation.service.js';
import { PayrollPeriodLockService } from './payroll-period-lock.service.js';
import { PayrollSyncStatusService } from './payroll-sync-status.service.js';

const EDITABLE_STATUSES: PayrollPeriodStatus[] = [
  PayrollPeriodStatus.DRAFT,
  PayrollPeriodStatus.CALCULATED,
];

@Injectable()
export class PayrollPeriodService {
  constructor(
    private readonly db: DatabaseService,
    private readonly earnings: StaffEarningsService,
    private readonly locationService: LocationService,
    private readonly publisher: DomainEventPublisher,
    private readonly calculations: PayrollCalculationService,
    private readonly locks: PayrollPeriodLockService,
    private readonly syncStatus: PayrollSyncStatusService,
  ) {}

  async create(
    locationId: string,
    dto: CreatePayrollPeriodDto,
    actor: AuditActor,
  ): Promise<PayrollPeriod> {
    const startDate = TimeUtils.dateOnly(dto.startDate),
      endDate = TimeUtils.dateOnly(dto.endDate);
    if (endDate < startDate)
      throw new AppException(
        ErrorCode.PAYROLL_PERIOD_DATES_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    const { currency } = await this.locationService.getLocale(locationId);
    const period = await this.db.$transaction(async (tx) => {
      await this.locks.lockLocation(locationId, tx);
      const overlap = await tx.payrollPeriod.findFirst({
        where: {
          location: ACTIVE_LOCATION_WHERE,
          locationId,
          startDate: { lte: endDate },
          endDate: { gte: startDate },
        },
      });
      if (overlap)
        throw new AppException(
          ErrorCode.PAYROLL_PERIOD_OVERLAP,
          HttpStatus.CONFLICT,
        );
      const created = await tx.payrollPeriod.create({
        data: {
          locationId,
          name: dto.name ?? null,
          startDate,
          endDate,
          currency,
          createdAt: actionNow(),
        },
      });
      await this.publishPayrollAudit(
        tx,
        PayrollPeriodCreated,
        { periodId: created.id },
        locationId,
        created.id,
        AuditEvent.PAYROLL_PERIOD_CREATED,
        AuditActionType.CREATE,
        actor,
        { startDate: dto.startDate, endDate: dto.endDate },
      );
      return created;
    });
    return period;
  }

  async search(
    locationId: string,
    dto: PayrollPeriodSearchRequestDto,
  ): Promise<PaginatedResult<PayrollPeriodWithResults>> {
    const where: Prisma.PayrollPeriodWhereInput = {
      location: ACTIVE_LOCATION_WHERE,
      locationId,
    };
    if (dto.status) where.status = dto.status;

    const direction = dto.orderDirection ?? OrderDirection.DESC;
    const orderBy: Prisma.PayrollPeriodOrderByWithRelationInput = {
      [dto.orderBy ?? PayrollPeriodSearchOrderBy.START_DATE]: direction,
    };

    const findArgs = {
      where,
      orderBy: stableOrderBy(orderBy, direction),
      include: { results: { orderBy: { staffName: 'asc' as const } } },
      skip: (dto.page - 1) * dto.pageSize,
      take: dto.pageSize,
    };

    const [items, totalItems] = await this.db.$transaction([
      this.db.payrollPeriod.findMany(findArgs),
      this.db.payrollPeriod.count({ where }),
    ]);
    return { items, totalItems };
  }

  async getStatusCounts(
    locationId: string,
  ): Promise<{ status: PayrollPeriodStatus; count: number }[]> {
    const rows = await this.db.payrollPeriod.groupBy({
      by: ['status'],
      where: { location: ACTIVE_LOCATION_WHERE, locationId },
      _count: { _all: true },
    });
    return rows.map((r) => ({ status: r.status, count: r._count._all }));
  }

  /**
   * Closed periods: a new manual earning on a day inside is rejected (same filter as
   * `assertDateUnlocked`), a commission correction of such a day goes to an open one. With
   * `from`/`to` only the periods that touch [from, to].
   */
  async listLockedRanges(
    locationId: string,
    from?: Date,
    to?: Date,
  ): Promise<LockedPayrollRange[]> {
    return this.db.payrollPeriod.findMany({
      where: {
        ...lockedPeriodWhere(locationId),
        ...(to ? { startDate: { lte: to } } : {}),
        ...(from ? { endDate: { gte: from } } : {}),
      },
      select: { startDate: true, endDate: true },
      orderBy: { startDate: 'asc' },
    });
  }

  /** Periods of any status that touch [from, to]: days they cover are in a period. */
  listCoveringRanges(
    locationId: string,
    from: Date,
    to: Date,
  ): Promise<LockedPayrollRange[]> {
    return this.db.payrollPeriod.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        startDate: { lte: to },
        endDate: { gte: from },
      },
      select: { startDate: true, endDate: true },
      orderBy: { startDate: 'asc' },
    });
  }

  /** The latest paid period with a result of the member, with that result's total. */
  async lastPaidFor(
    locationId: string,
    staffId: string,
  ): Promise<StaffLastPaidPayroll | null> {
    const result = await this.db.payrollResult.findFirst({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        staffId,
        period: { status: PayrollPeriodStatus.PAID, paidAt: { not: null } },
      },
      orderBy: [{ period: { paidAt: 'desc' } }, { id: 'asc' }],
      include: { period: true },
    });
    if (!result?.period.paidAt) return null;
    return {
      periodId: result.periodId,
      name: result.period.name,
      startDate: result.period.startDate,
      endDate: result.period.endDate,
      paidAt: result.period.paidAt,
      total: result.totalAmount,
    };
  }

  /** Results of one member by period, the newest period first unless `direction` says otherwise. */
  async searchResultsForStaff(
    locationId: string,
    staffId: string,
    page: number,
    pageSize: number,
    direction: OrderDirection,
  ): Promise<PaginatedResult<StaffPayrollResultRow>> {
    const where: Prisma.PayrollResultWhereInput = {
      location: ACTIVE_LOCATION_WHERE,
      locationId,
      staffId,
    };
    const [items, totalItems] = await this.db.$transaction([
      this.db.payrollResult.findMany({
        where,
        orderBy: stableOrderBy({ period: { startDate: direction } }, direction),
        include: { period: true },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.db.payrollResult.count({ where }),
    ]);
    return { items, totalItems };
  }

  /** The member has an earning or a result in any period: the card cannot be deleted. */
  async staffHasHistory(staffId: string): Promise<boolean> {
    const [earned, resulted] = await Promise.all([
      this.earnings.hasAny(staffId),
      this.db.payrollResult.count({ where: { staffId }, take: 1 }),
    ]);
    return earned || resulted > 0;
  }

  async findById(periodId: string): Promise<PayrollPeriodWithResults> {
    const period = await this.db.payrollPeriod.findUnique({
      where: { location: ACTIVE_LOCATION_WHERE, id: periodId },
      include: { results: { orderBy: { staffName: 'asc' } } },
    });
    if (!period)
      throw new AppException(
        ErrorCode.PAYROLL_PERIOD_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return period;
  }

  async delete(periodId: string, actor: AuditActor): Promise<void> {
    const period = await this.findById(periodId);
    if (!EDITABLE_STATUSES.includes(period.status)) {
      throw new AppException(
        ErrorCode.PAYROLL_PERIOD_INVALID_STATUS,
        HttpStatus.CONFLICT,
      );
    }
    await this.db.$transaction(async (tx) => {
      await this.locks.lockUnchangedPeriod(period, tx);
      await this.earnings.detachPeriodEarnings(periodId, tx);
      await this.earnings.deleteDraftPeriodComponents(
        period.locationId,
        periodId,
        period.startDate,
        period.endDate,
        tx,
      );
      await tx.payrollPeriod.delete({ where: { id: periodId } });
      await this.publishPayrollAudit(
        tx,
        PayrollPeriodDeleted,
        { periodId },
        period.locationId,
        periodId,
        AuditEvent.PAYROLL_PERIOD_DELETED,
        AuditActionType.DELETE,
        actor,
        {},
      );
    });
  }

  async calculate(
    periodId: string,
    actor: AuditActor,
  ): Promise<PayrollPeriodWithResults> {
    const period = await this.findById(periodId);
    if (!EDITABLE_STATUSES.includes(period.status))
      throw new AppException(
        ErrorCode.PAYROLL_PERIOD_INVALID_STATUS,
        HttpStatus.CONFLICT,
      );
    await this.syncStatus.assertSynced(period.locationId);
    return this.calculations.calculate(period, (tx, updated) =>
      this.publishPayrollAudit(
        tx,
        PayrollPeriodCalculated,
        { periodId, staffCount: updated.results.length },
        period.locationId,
        periodId,
        AuditEvent.PAYROLL_CALCULATED,
        AuditActionType.ACTION,
        actor,
        { staffCount: updated.results.length },
      ),
    );
  }

  async approve(periodId: string, actor: AuditActor): Promise<PayrollPeriod> {
    const period = await this.findById(periodId);
    if (period.status !== PayrollPeriodStatus.CALCULATED) {
      throw new AppException(
        ErrorCode.PAYROLL_PERIOD_INVALID_STATUS,
        HttpStatus.CONFLICT,
      );
    }
    await this.syncStatus.assertSynced(period.locationId);
    const { timezone } = await this.locationService.getLocale(period.locationId);
    const updated = await this.db.$transaction(async (tx) => {
      await this.locks.lockUnchangedPeriod(period, tx);
      const saved = await tx.payrollPeriod.update({
        where: { id: periodId },
        data: {
          status: PayrollPeriodStatus.APPROVED,
          approvedAt: actionNow(),
          approvedById: actor.id ?? null,
          approvedByName: actor.name,
        },
      });
      // Approve what was calculated: rows written since go to the next open period (decided
      // 2026-12-06), also those a sync wrote between the pending check and this transaction.
      await this.earnings.moveUncounted(tx, saved, timezone);
      await this.publishPayrollAudit(
        tx,
        PayrollPeriodApproved,
        { periodId },
        period.locationId,
        periodId,
        AuditEvent.PAYROLL_APPROVED,
        AuditActionType.ACTION,
        actor,
        {},
      );
      return saved;
    });
    return updated;
  }

  async pay(periodId: string, actor: AuditActor): Promise<PayrollPeriod> {
    const period = await this.findById(periodId);
    if (period.status !== PayrollPeriodStatus.APPROVED) {
      throw new AppException(
        ErrorCode.PAYROLL_PERIOD_INVALID_STATUS,
        HttpStatus.CONFLICT,
      );
    }
    const updated = await this.db.$transaction(async (tx) => {
      await this.locks.lockUnchangedPeriod(period, tx);
      const saved = await tx.payrollPeriod.update({
        where: { id: periodId },
        data: {
          status: PayrollPeriodStatus.PAID,
          paidAt: actionNow(),
          paidById: actor.id ?? null,
          paidByName: actor.name,
        },
      });
      await this.publishPayrollAudit(
        tx,
        PayrollPeriodPaid,
        { periodId },
        period.locationId,
        periodId,
        AuditEvent.PAYROLL_PAID,
        AuditActionType.ACTION,
        actor,
        {},
      );
      return saved;
    });
    return updated;
  }

  async correct(
    resultId: string,
    dto: CreatePayrollCorrectionDto,
    actor: AuditActor,
  ): Promise<StaffEarning> {
    const result = await this.db.payrollResult.findUnique({
      where: { location: ACTIVE_LOCATION_WHERE, id: resultId },
      include: { period: true },
    });
    if (!result)
      throw new AppException(
        ErrorCode.PAYROLL_RESULT_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    if (
      result.period.status !== PayrollPeriodStatus.APPROVED &&
      result.period.status !== PayrollPeriodStatus.PAID
    ) {
      throw new AppException(
        ErrorCode.PAYROLL_CORRECTION_NOT_ALLOWED,
        HttpStatus.CONFLICT,
      );
    }

    const amount = MoneyUtils.decimal(dto.amount);
    if (amount.isZero())
      throw new AppException(
        ErrorCode.STAFF_EARNING_AMOUNT_INVALID,
        HttpStatus.BAD_REQUEST,
      );

    const { timezone } = await this.locationService.getLocale(
      result.locationId,
    );
    const today = TimeUtils.zonedDateStr(new Date(), timezone);
    const afterPeriod = TimeUtils.addDaysStr(
      TimeUtils.dateOnlyStr(result.period.endDate),
      1,
    );
    const earnedOn =
      today > TimeUtils.dateOnlyStr(result.period.endDate)
        ? TimeUtils.dateOnly(today)
        : TimeUtils.dateOnly(afterPeriod);

    return this.earnings.createPeriodCorrection({
      locationId: result.locationId,
      staffId: result.staffId,
      resultId: result.id,
      amount,
      currency: result.currency,
      timezone,
      earnedOn,
      reason: dto.reason,
      key: dto.idempotencyKey,
      actor,
    });
  }

  /** Rows of a calculated period's days written after its calculation, per staff member. */
  async uncounted(periodId: string): Promise<UncountedStaffEarnings[]> {
    return this.earnings.uncountedByStaff(await this.findById(periodId));
  }

  async findResultById(
    resultId: string,
  ): Promise<PayrollResult & { period: PayrollPeriod; staff: Staff }> {
    const result = await this.db.payrollResult.findUnique({
      where: { location: ACTIVE_LOCATION_WHERE, id: resultId },
      include: { period: true, staff: true },
    });
    if (!result)
      throw new AppException(
        ErrorCode.PAYROLL_RESULT_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return result;
  }

  private async publishPayrollAudit<TData>(
    tx: Prisma.TransactionClient,
    type: DomainEventType<TData>,
    data: TData,
    locationId: string,
    entityId: string,
    eventType: AuditEvent,
    actionType: AuditActionType,
    actor: AuditActor,
    payload: AuditPayload,
  ): Promise<void> {
    await this.publisher.publish(tx, type, {
      locationId,
      actor,
      subject: { type: AuditEntity.PAYROLL, id: entityId },
      data,
      audit: {
        entityType: AuditEntity.PAYROLL,
        entityId,
        eventType,
        actionType,
        payload,
      },
    });
  }
}
