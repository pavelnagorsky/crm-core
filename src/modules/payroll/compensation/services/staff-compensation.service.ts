import { HttpStatus, Injectable } from '@nestjs/common';
import { LocationFeature, Prisma, StaffCompensationPlan } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { PrismaErrorCode } from '../../../../shared/database/errors/prisma-error-codes.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { ServiceCatalogFacade } from '../../../services/catalog/service-catalog.facade.js';
import { assertStaffHasPayroll } from '../../../staff/rules/staff-kind.rules.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { StaffCompensationUpdated } from '../../events/staff-compensation.events.js';
import { ReplaceCompensationPlanDto } from '../dto/replace-compensation-plan.dto.js';
import { CommissionBase } from '../enums/commission-base.enum.js';
import { CompensationSalaryMode } from '../enums/compensation-salary-mode.enum.js';
import { CompensationPlanWithRates } from '../interfaces/compensation-plan-with-rates.interface.js';
import { assertCompensationVersionStart } from '../rules/compensation-plan.rules.js';

@Injectable()
export class StaffCompensationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly staffService: StaffService,
    private readonly serviceCatalog: ServiceCatalogFacade,
    private readonly locationService: LocationService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async hasAnyPlan(locationId: string): Promise<boolean> {
    return (
      (await this.db.staffCompensationPlan.count({ where: { locationId } })) > 0
    );
  }

  async listHistory(staffId: string): Promise<CompensationPlanWithRates[]> {
    const staff = await this.staffService.findById(staffId);
    return this.db.staffCompensationPlan.findMany({
      where: { location: ACTIVE_LOCATION_WHERE, staffId: staff.id },
      include: { serviceRates: true },
      orderBy: { effectiveFrom: 'desc' },
    });
  }

  async findCurrent(
    staffId: string,
  ): Promise<CompensationPlanWithRates | null> {
    const staff = await this.staffService.findById(staffId);
    const { timezone } = await this.locationService.getLocale(staff.locationId);
    return this.resolveForDate(
      staff.id,
      TimeUtils.dateOnly(TimeUtils.zonedDateStr(new Date(), timezone)),
    );
  }

  async resolveForDate(
    staffId: string,
    onDate: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<CompensationPlanWithRates | null> {
    const day = TimeUtils.dateOnly(TimeUtils.dateOnlyStr(onDate));
    return (tx ?? this.db).staffCompensationPlan.findFirst({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        staffId,
        effectiveFrom: { lte: day },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: day } }],
      },
      include: { serviceRates: true },
      orderBy: { effectiveFrom: 'desc' },
    });
  }

  async listOverlapping(
    staffIds: string[],
    from: Date,
    to: Date,
  ): Promise<CompensationPlanWithRates[]> {
    if (staffIds.length === 0) return [];
    return this.db.staffCompensationPlan.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        staffId: { in: staffIds },
        effectiveFrom: { lte: to },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: from } }],
      },
      include: { serviceRates: true },
      orderBy: { effectiveFrom: 'asc' },
    });
  }

  /** Plans by id with their service rates; a line keeps the plan of its first commission. */
  async findByIds(
    planIds: readonly string[],
    tx?: Prisma.TransactionClient,
  ): Promise<Map<string, CompensationPlanWithRates>> {
    if (planIds.length === 0) return new Map();
    const plans = await (tx ?? this.db).staffCompensationPlan.findMany({
      where: { id: { in: [...new Set(planIds)] } },
      include: { serviceRates: true },
    });
    return new Map(plans.map((plan) => [plan.id, plan]));
  }

  async replace(
    staffId: string,
    dto: ReplaceCompensationPlanDto,
    actor: AuditActor,
  ): Promise<StaffCompensationPlan> {
    const staff = await this.staffService.findById(staffId);
    assertStaffHasPayroll(staff.kind);
    if (dto.groupSessionRate != null || dto.groupAttendeeRate != null)
      await this.locationService.assertFeature(
        staff.locationId,
        LocationFeature.GROUPS,
      );
    const serviceIds = (dto.serviceRates ?? []).map((rate) => rate.serviceId);
    await this.serviceCatalog.assertServiceIdsInLocation(
      staff.locationId,
      serviceIds,
    );

    const effectiveFrom = TimeUtils.dateOnly(dto.effectiveFrom);
    const previousDay = TimeUtils.dateOnly(
      TimeUtils.addDaysStr(dto.effectiveFrom, -1),
    );

    const latest = await this.db.staffCompensationPlan.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, staffId },
      include: { serviceRates: true },
      orderBy: { effectiveFrom: 'desc' },
    });

    assertCompensationVersionStart(latest, effectiveFrom);
    const serviceRates = this.nextServiceRates(dto, latest);

    const { currency } = await this.locationService.getLocale(staff.locationId);
    return this.db.$transaction(async (tx) => {
      if (latest && latest.effectiveTo === null) {
        await tx.staffCompensationPlan.update({
          where: { id: latest.id },
          data: { effectiveTo: previousDay },
        });
      }

      let plan: StaffCompensationPlan;
      try {
        plan = await tx.staffCompensationPlan.create({
          data: {
            locationId: staff.locationId,
            staffId,
            effectiveFrom,
            fixedSalaryAmount: dto.fixedSalaryAmount ?? null,
            hourlyRate: dto.hourlyRate ?? null,
            serviceCommissionPercent: dto.serviceCommissionPercent ?? null,
            productCommissionPercent: dto.productCommissionPercent ?? null,
            loyaltySaleCommissionPercent:
              dto.loyaltySaleCommissionPercent ?? null,
            groupSessionRate: dto.groupSessionRate ?? null,
            groupAttendeeRate: dto.groupAttendeeRate ?? null,
            salaryMode:
              dto.salaryMode ?? CompensationSalaryMode.GUARANTEED_MINIMUM,
            commissionBase: dto.commissionBase ?? CommissionBase.CHARGED,
            excludeBonusPaidPart: dto.excludeBonusPaidPart ?? false,
            note: dto.note ?? null,
            serviceRates: serviceRates.length
              ? {
                  create: serviceRates.map((rate) => ({
                    serviceId: rate.serviceId,
                    commissionPercent: rate.commissionPercent,
                  })),
                }
              : undefined,
          },
        });
      } catch (e: any) {
        if (e?.code === PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION) {
          throw new AppException(
            ErrorCode.COMPENSATION_PLAN_EFFECTIVE_FROM_INVALID,
            HttpStatus.CONFLICT,
          );
        }
        throw e;
      }
      await this.publisher.publish(tx, StaffCompensationUpdated, {
        locationId: staff.locationId,
        actor,
        subject: { type: AuditEntity.STAFF, id: staffId },
        data: { staffId, planId: plan.id },
        audit: {
          entityType: AuditEntity.STAFF,
          entityId: staffId,
          eventType: AuditEvent.STAFF_COMPENSATION_UPDATED,
          actionType: AuditActionType.MODIFY,
          payload: {
            effectiveFrom: dto.effectiveFrom,
            serviceCommissionPercent: dto.serviceCommissionPercent ?? null,
            productCommissionPercent: dto.productCommissionPercent ?? null,
            loyaltySaleCommissionPercent:
              dto.loyaltySaleCommissionPercent ?? null,
            groupSessionRate: dto.groupSessionRate ?? null,
            groupAttendeeRate: dto.groupAttendeeRate ?? null,
            fixedSalaryAmount: dto.fixedSalaryAmount ?? null,
            hourlyRate: dto.hourlyRate ?? null,
            salaryMode: plan.salaryMode,
            commissionBase: plan.commissionBase,
            excludeBonusPaidPart: plan.excludeBonusPaidPart,
            currency,
          },
        },
      });
      return plan;
    });
  }

  private nextServiceRates(
    dto: ReplaceCompensationPlanDto,
    latest: CompensationPlanWithRates | null,
  ): { serviceId: string; commissionPercent: string }[] {
    if (dto.serviceRates) return dto.serviceRates;
    return (
      latest?.serviceRates.map((rate) => ({
        serviceId: rate.serviceId,
        commissionPercent: rate.commissionPercent.toString(),
      })) ?? []
    );
  }
}
