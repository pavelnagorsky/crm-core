import { HttpStatus, Injectable } from '@nestjs/common';
import {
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
import { BookingWithItems } from '../../../bookings/interfaces/booking-with-items.interface.js';
import { DomainEventType } from '../../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { OrderWithItems } from '../../../orders/interfaces/order-with-items.interface.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { CompensationPlanWithRates } from '../../compensation/interfaces/compensation-plan-with-rates.interface.js';
import { StaffCompensationService } from '../../compensation/services/staff-compensation.service.js';
import { EarningCalculator } from '../calculators/earning.calculator.js';
import { PayrollResultCorrected } from '../../events/payroll-period.events.js';
import {
  StaffEarningAdded,
  StaffEarningReversed,
} from '../../events/staff-earning.events.js';
import { CreateManualEarningDto } from '../dto/create-manual-earning.dto.js';
import { PayrollPeriodEarningsRequestDto } from '../dto/payroll-period-earnings-request.dto.js';
import { RecordProductSaleDto } from '../dto/record-product-sale.dto.js';
import { StaffEarningSearchRequestDto } from '../dto/staff-earning-search-request.dto.js';
import { StaffEarningSearchOrderBy } from '../enums/staff-earning-search-order-by.enum.js';
import { LoyaltyRefundCommissionInput } from '../interfaces/loyalty-refund-commission-input.interface.js';
import { LoyaltySaleCommissionLine } from '../interfaces/loyalty-sale-commission-line.interface.js';
import { ProductOrderCommissionLine } from '../interfaces/product-order-commission-line.interface.js';
import { ProductReturnShare } from '../interfaces/product-return-share.interface.js';
import { ProductSaleEarningReversalService } from './product-sale-earning-reversal.service.js';
import { StaffEarningWriterService } from './staff-earning-writer.service.js';

@Injectable()
export class StaffEarningsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly compensation: StaffCompensationService,
    private readonly calculator: EarningCalculator,
    private readonly staffService: StaffService,
    private readonly locationService: LocationService,
    private readonly publisher: DomainEventPublisher,
    private readonly writer: StaffEarningWriterService,
    private readonly productSaleReversals: ProductSaleEarningReversalService,
  ) {}

  async recordForCompletedBooking(
    booking: BookingWithItems,
    tx: Prisma.TransactionClient,
    order?: OrderWithItems,
  ): Promise<StaffEarning[]> {
    return this.createBookingCommission(booking, tx, order);
  }

  async reverseForBooking(
    booking: BookingWithItems,
    reason: string | null,
    actor?: AuditActor,
    tx?: Prisma.TransactionClient,
  ): Promise<StaffEarning[]> {
    return this.reverseBookingCommission(booking, reason, actor, tx);
  }

  async syncForCompletedBooking(
    booking: BookingWithItems,
    actor: AuditActor,
    tx: Prisma.TransactionClient,
    order?: OrderWithItems,
  ): Promise<StaffEarning[]> {
    const { timezone, currency } = await this.locationService.getLocale(
      booking.locationId,
    );
    const earnedOn = TimeUtils.dateOnly(
      TimeUtils.zonedDateStr(booking.startAt, timezone),
    );
    const corrections: StaffEarning[] = [];
    let dateChecked = false;
    const orderItemByBookingItemId = this.orderItemByBookingItemId(order);

    for (const item of booking.items) {
      const existing = await tx.staffEarning.findMany({
        where: {
          location: ACTIVE_LOCATION_WHERE,
          locationId: booking.locationId,
          bookingItemId: item.id,
          source: StaffEarningSource.BOOKING,
        },
      });
      const netByStaff = new Map<string, Prisma.Decimal>();
      for (const earning of existing) {
        netByStaff.set(
          earning.staffId,
          (netByStaff.get(earning.staffId) ?? new Prisma.Decimal(0)).plus(
            earning.amount,
          ),
        );
      }

      const plan = await this.compensation.resolveForDate(
        item.staffId,
        earnedOn,
        tx,
      );
      const percent = plan
        ? this.compensation.resolveServicePercent(plan, item.serviceId)
        : null;
      const base = this.calculator.serviceBase(item, plan?.commissionBase);
      const expected =
        percent === null
          ? new Prisma.Decimal(0)
          : this.calculator.commission(base, percent);
      const affectedStaffIds = new Set([...netByStaff.keys(), item.staffId]);

      for (const staffId of affectedStaffIds) {
        const current = netByStaff.get(staffId) ?? new Prisma.Decimal(0);
        const target =
          staffId === item.staffId ? expected : new Prisma.Decimal(0);
        const delta = target.minus(current);
        if (delta.equals(0)) continue;
        if (!dateChecked) {
          await this.writer.assertDateUnlocked(
            booking.locationId,
            earnedOn,
            tx,
          );
          dateChecked = true;
        }
        corrections.push(
          await this.writer.insert(
            {
              locationId: booking.locationId,
              staffId,
              type: StaffEarningType.CORRECTION,
              source: StaffEarningSource.BOOKING,
              earnedOn,
              amount: delta,
              currency,
              baseAmount: MoneyUtils.decimal(base),
              ratePercent:
                staffId === item.staffId && percent !== null
                  ? MoneyUtils.decimal(percent)
                  : null,
              description: item.serviceTitle,
              reason: 'Booking price or assignment updated',
              actorId: actor.id ?? null,
              actorName: actor.name,
              idempotencyKey: this.writer.idempotencyKey({
                kind: 'bookingAdjustment',
                bookingItemId: item.id,
              }),
              compensationPlanId:
                staffId === item.staffId ? (plan?.id ?? null) : null,
              bookingId: booking.id,
              bookingItemId: item.id,
              orderId: order?.id,
              orderItemId: orderItemByBookingItemId.get(item.id),
            },
            tx,
          ),
        );
      }
    }
    return corrections;
  }

  async createManual(
    locationId: string,
    staffId: string,
    dto: CreateManualEarningDto,
    actor: AuditActor,
  ): Promise<StaffEarning> {
    const staff = await this.staffService.findById(staffId);
    if (staff.locationId !== locationId)
      throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND);
    const { timezone, currency } =
      await this.locationService.getLocale(locationId);
    const earnedOnStr =
      dto.earnedOn ?? TimeUtils.zonedDateStr(new Date(), timezone);
    const earnedOn = TimeUtils.dateOnly(earnedOnStr);
    await this.writer.assertDateUnlocked(locationId, earnedOn);

    const amount = this.calculator.manualAmount(dto.type, dto.amount);
    return this.db.$transaction(async (tx) => {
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
          idempotencyKey: this.writer.idempotencyKey({ kind: 'manual' }),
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

  async recordProductSale(
    locationId: string,
    dto: RecordProductSaleDto,
    actor: AuditActor,
  ): Promise<StaffEarning> {
    const staff = await this.staffService.findById(dto.staffId);
    if (staff.locationId !== locationId)
      throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND);
    const { currency } = await this.locationService.getLocale(locationId);
    const earnedOn = TimeUtils.dateOnly(dto.soldOn);
    const plan = await this.compensation.resolveForDate(staff.id, earnedOn);
    if (!plan || plan.productCommissionPercent === null) {
      throw new AppException(
        ErrorCode.PRODUCT_COMMISSION_NOT_CONFIGURED,
        HttpStatus.CONFLICT,
      );
    }

    const amount = this.calculator.commission(
      dto.amount,
      plan.productCommissionPercent,
    );
    return this.db.$transaction(async (tx) => {
      const earning = await this.writer.insert(
        {
          locationId,
          staffId: staff.id,
          type: StaffEarningType.PRODUCT_COMMISSION,
          source: StaffEarningSource.PRODUCT_SALE,
          earnedOn,
          amount,
          currency,
          baseAmount: MoneyUtils.decimal(dto.amount),
          ratePercent: MoneyUtils.decimal(plan.productCommissionPercent),
          description: dto.description,
          actorId: actor.id ?? null,
          actorName: actor.name,
          idempotencyKey: this.writer.idempotencyKey({
            kind: 'product',
            externalId: dto.externalId,
          }),
          compensationPlanId: plan.id,
          externalId: dto.externalId,
        },
        tx,
      );
      await this.publishEarningAudit(
        tx,
        StaffEarningAdded,
        {
          earningId: earning.id,
          staffId: staff.id,
          type: StaffEarningType.PRODUCT_COMMISSION,
        },
        locationId,
        staff.id,
        AuditEvent.STAFF_EARNING_ADDED,
        actor,
        {
          type: StaffEarningType.PRODUCT_COMMISSION,
          amount: MoneyUtils.format(amount),
          currency,
          externalId: dto.externalId,
        },
      );
      return earning;
    });
  }

  async recordForProductOrder(
    locationId: string,
    orderId: string,
    occurredAt: Date,
    currency: string,
    lines: ProductOrderCommissionLine[],
    tx: Prisma.TransactionClient,
  ): Promise<StaffEarning[]> {
    if (lines.length === 0) return [];
    const { timezone } = await this.locationService.getLocale(locationId);
    const earnedOn = TimeUtils.dateOnly(
      TimeUtils.zonedDateStr(occurredAt, timezone),
    );
    const earnings: StaffEarning[] = [];
    let dateChecked = false;
    for (const line of lines) {
      const plan = await this.compensation.resolveForDate(
        line.staffId,
        earnedOn,
        tx,
      );
      if (!plan || plan.productCommissionPercent == null) continue;
      if (!dateChecked) {
        await this.writer.assertDateUnlocked(locationId, earnedOn, tx);
        dateChecked = true;
      }
      const base = this.calculator.productBase(
        line.amount,
        line.listAmount,
        plan.commissionBase,
      );
      const amount = this.calculator.commission(
        base,
        plan.productCommissionPercent,
      );
      earnings.push(
        await this.writer.insert(
          {
            locationId,
            staffId: line.staffId,
            type: StaffEarningType.PRODUCT_COMMISSION,
            source: StaffEarningSource.PRODUCT_SALE,
            earnedOn,
            amount,
            currency,
            baseAmount: base,
            ratePercent: plan.productCommissionPercent,
            description: line.description,
            idempotencyKey: this.writer.idempotencyKey({
              kind: 'orderItem',
              orderItemId: line.orderItemId,
            }),
            compensationPlanId: plan.id,
            orderId,
            orderItemId: line.orderItemId,
          },
          tx,
        ),
      );
    }
    return earnings;
  }

  async reverseForProductOrder(
    locationId: string,
    orderId: string,
    reason: string,
    actor: AuditActor,
    tx: Prisma.TransactionClient,
  ): Promise<StaffEarning[]> {
    return this.productSaleReversals.reverse(
      locationId,
      orderId,
      reason,
      actor,
      tx,
    );
  }

  async reverseForProductOrderItem(
    locationId: string,
    orderId: string,
    orderItemId: string,
    reason: string,
    actor: AuditActor,
    tx: Prisma.TransactionClient,
  ): Promise<StaffEarning[]> {
    return this.productSaleReversals.reverse(
      locationId,
      orderId,
      reason,
      actor,
      tx,
      orderItemId,
    );
  }

  async reverseForProductOrderItemAmount(
    locationId: string,
    orderId: string,
    orderItemId: string,
    baseAmount: Prisma.Decimal,
    reason: string,
    actor: AuditActor,
    tx: Prisma.TransactionClient,
    orderReturnItemId?: string,
    returnShare?: ProductReturnShare,
  ): Promise<StaffEarning[]> {
    return this.productSaleReversals.reverse(
      locationId,
      orderId,
      reason,
      actor,
      tx,
      orderItemId,
      new Map([[orderItemId, baseAmount]]),
      orderReturnItemId
        ? new Map([[orderItemId, orderReturnItemId]])
        : new Map(),
      returnShare ? new Map([[orderItemId, returnShare]]) : new Map(),
    );
  }

  /**
   * The seller's commission for a sold certificate or abonement (docs/loyalty-stage3-api.md,
   * section 4): the seller's plan on the sale date, the base is the line price. null when the
   * plan has no `loyaltySaleCommissionPercent`.
   */
  async recordForLoyaltySale(
    line: LoyaltySaleCommissionLine,
    tx: Prisma.TransactionClient,
  ): Promise<StaffEarning | null> {
    const earnedOn = await this.localDay(line.locationId, line.occurredAt);
    const plan = await this.compensation.resolveForDate(
      line.sellerStaffId,
      earnedOn,
      tx,
    );
    if (!plan || plan.loyaltySaleCommissionPercent == null) return null;
    await this.writer.assertDateUnlocked(line.locationId, earnedOn, tx);
    return this.writer.insert(
      {
        locationId: line.locationId,
        staffId: line.sellerStaffId,
        type: StaffEarningType.LOYALTY_SALE_COMMISSION,
        source: StaffEarningSource.LOYALTY_SALE,
        earnedOn,
        amount: this.calculator.commission(
          line.price,
          plan.loyaltySaleCommissionPercent,
        ),
        currency: line.currency,
        baseAmount: line.price,
        ratePercent: plan.loyaltySaleCommissionPercent,
        description: line.description,
        idempotencyKey: this.writer.idempotencyKey({
          kind: 'orderItem',
          orderItemId: line.orderItemId,
          type: StaffEarningType.LOYALTY_SALE_COMMISSION,
        }),
        compensationPlanId: plan.id,
        orderId: line.orderId,
        orderItemId: line.orderItemId,
      },
      tx,
    );
  }

  /**
   * Money returned for a certificate or abonement: a negative line of
   * `-commission × refundAmount / price` on the refund date. null when the sale earned nothing.
   */
  async reverseForLoyaltyRefund(
    input: LoyaltyRefundCommissionInput,
    tx: Prisma.TransactionClient,
  ): Promise<StaffEarning | null> {
    const original = await tx.staffEarning.findFirst({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        orderItemId: input.orderItemId,
        type: StaffEarningType.LOYALTY_SALE_COMMISSION,
      },
    });
    if (!original?.baseAmount || original.baseAmount.lte(0)) return null;
    if (input.refundAmount.lte(0)) return null;
    const remaining = original.amount.plus(
      await this.loyaltyCorrections(tx, original.orderItemId!),
    );
    if (remaining.lte(0)) return null;
    const share = MoneyUtils.quantize(
      original.amount.mul(input.refundAmount).div(original.baseAmount),
    );
    const amount = Prisma.Decimal.min(share, remaining);
    const earnedOn = await this.localDay(original.locationId, input.occurredAt);
    await this.writer.assertDateUnlocked(original.locationId, earnedOn, tx);
    return this.writer.insert(
      {
        locationId: original.locationId,
        staffId: original.staffId,
        type: StaffEarningType.CORRECTION,
        source: StaffEarningSource.LOYALTY_SALE,
        earnedOn,
        amount: amount.neg(),
        currency: original.currency,
        baseAmount: input.refundAmount,
        ratePercent: original.ratePercent,
        description: original.description,
        reason: input.reason,
        actorId: input.actor.id ?? null,
        actorName: input.actor.name,
        idempotencyKey: this.writer.idempotencyKey({
          kind: 'loyaltyRefund',
          orderItemId: input.orderItemId,
        }),
        compensationPlanId: original.compensationPlanId,
        orderId: original.orderId,
        orderItemId: original.orderItemId,
        reversesEarningId: amount.equals(original.amount) ? original.id : null,
      },
      tx,
    );
  }

  /** A voided sale takes back what is left of its certificate and abonement commissions, on their own dates. */
  async reverseForLoyaltyOrder(
    locationId: string,
    orderId: string,
    reason: string,
    actor: AuditActor,
    tx: Prisma.TransactionClient,
  ): Promise<StaffEarning[]> {
    const originals = await tx.staffEarning.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        orderId,
        type: StaffEarningType.LOYALTY_SALE_COMMISSION,
      },
    });
    const reversals: StaffEarning[] = [];
    for (const original of originals) {
      const remaining = original.amount.plus(
        await this.loyaltyCorrections(tx, original.orderItemId!),
      );
      if (remaining.lte(0)) continue;
      await this.writer.assertDateUnlocked(locationId, original.earnedOn, tx);
      reversals.push(
        await this.writer.insert(
          {
            locationId,
            staffId: original.staffId,
            type: StaffEarningType.CORRECTION,
            source: StaffEarningSource.LOYALTY_SALE,
            earnedOn: original.earnedOn,
            amount: remaining.neg(),
            currency: original.currency,
            baseAmount: original.baseAmount,
            ratePercent: original.ratePercent,
            description: original.description,
            reason,
            actorId: actor.id ?? null,
            actorName: actor.name,
            idempotencyKey: this.writer.idempotencyKey({
              kind: 'earningReversal',
              earningId: original.id,
            }),
            compensationPlanId: original.compensationPlanId,
            orderId,
            orderItemId: original.orderItemId,
            reversesEarningId: remaining.equals(original.amount)
              ? original.id
              : null,
          },
          tx,
        ),
      );
    }
    return reversals;
  }

  /** Σ of the (negative) corrections already written for a loyalty sale line. */
  private async loyaltyCorrections(
    tx: Prisma.TransactionClient,
    orderItemId: string,
  ): Promise<Prisma.Decimal> {
    const corrections = await tx.staffEarning.findMany({
      where: {
        orderItemId,
        type: StaffEarningType.CORRECTION,
        source: StaffEarningSource.LOYALTY_SALE,
      },
      select: { amount: true },
    });
    return corrections.reduce(
      (sum, correction) => sum.plus(correction.amount),
      new Prisma.Decimal(0),
    );
  }

  private async localDay(locationId: string, at: Date): Promise<Date> {
    const { timezone } = await this.locationService.getLocale(locationId);
    return TimeUtils.dateOnly(TimeUtils.zonedDateStr(at, timezone));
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
    earnedOn: Date;
    reason: string;
    actor: AuditActor;
  }): Promise<StaffEarning> {
    return this.db.$transaction(async (tx) => {
      const earning = await this.writer.insert(
        {
          locationId: params.locationId,
          staffId: params.staffId,
          type: StaffEarningType.CORRECTION,
          source: StaffEarningSource.PAYROLL,
          earnedOn: params.earnedOn,
          amount: params.amount,
          currency: params.currency,
          reason: params.reason,
          actorId: params.actor.id ?? null,
          actorName: params.actor.name,
          idempotencyKey: this.writer.idempotencyKey({
            kind: 'correction',
            resultId: params.resultId,
          }),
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
    if (!dto.isExport) {
      findArgs.skip = (dto.page - 1) * dto.pageSize;
      findArgs.take = dto.pageSize;
    }

    const [items, totalItems] = await this.db.$transaction([
      this.db.staffEarning.findMany(findArgs),
      this.db.staffEarning.count({ where }),
    ]);
    return { items, totalItems };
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
    if (!dto.isExport) {
      findArgs.skip = (dto.page - 1) * dto.pageSize;
      findArgs.take = dto.pageSize;
    }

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

  private async createBookingCommission(
    booking: BookingWithItems,
    tx: Prisma.TransactionClient,
    order?: OrderWithItems,
  ): Promise<StaffEarning[]> {
    const { timezone, currency } = await this.locationService.getLocale(
      booking.locationId,
    );
    const earnedOn = TimeUtils.dateOnly(
      TimeUtils.zonedDateStr(booking.startAt, timezone),
    );
    const earnings: StaffEarning[] = [];
    let dateChecked = false;
    const orderItemByBookingItemId = this.orderItemByBookingItemId(order);
    for (const item of booking.items) {
      const plan = await this.compensation.resolveForDate(
        item.staffId,
        earnedOn,
        tx,
      );
      if (!plan) continue;
      const percent = this.compensation.resolveServicePercent(
        plan,
        item.serviceId,
      );
      if (percent === null) continue;
      if (!dateChecked) {
        await this.writer.assertDateUnlocked(booking.locationId, earnedOn, tx);
        dateChecked = true;
      }
      const base = this.calculator.serviceBase(item, plan.commissionBase);
      const amount = this.calculator.commission(base, percent);
      earnings.push(
        await this.writer.insert(
          {
            locationId: booking.locationId,
            staffId: item.staffId,
            type: StaffEarningType.SERVICE_COMMISSION,
            source: StaffEarningSource.BOOKING,
            earnedOn,
            amount,
            currency,
            baseAmount: MoneyUtils.decimal(base),
            ratePercent: MoneyUtils.decimal(percent),
            description: item.serviceTitle,
            idempotencyKey: this.writer.idempotencyKey({
              kind: 'bookingItem',
              bookingItemId: item.id,
            }),
            compensationPlanId: plan.id,
            bookingId: booking.id,
            bookingItemId: item.id,
            orderId: order?.id,
            orderItemId: orderItemByBookingItemId.get(item.id),
          },
          tx,
        ),
      );
    }
    return earnings;
  }

  private async reverseBookingCommission(
    booking: BookingWithItems,
    reason: string | null,
    actor?: AuditActor,
    tx?: Prisma.TransactionClient,
  ): Promise<StaffEarning[]> {
    // The journal entry of a reversal joins the transaction of the change.
    if (!tx)
      return this.db.$transaction((inner) =>
        this.reverseBookingCommission(booking, reason, actor, inner),
      );
    const db = this.store(tx);
    const itemIds = booking.items.map((item) => item.id);
    const originals = await db.staffEarning.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId: booking.locationId,
        bookingItemId: { in: itemIds },
        source: StaffEarningSource.BOOKING,
        reversesEarningId: null,
      },
    });
    const reversals: StaffEarning[] = [];
    for (const original of originals) {
      const existingReversal = await db.staffEarning.findUnique({
        where: {
          location: ACTIVE_LOCATION_WHERE,
          reversesEarningId: original.id,
        },
      });
      if (existingReversal) {
        reversals.push(existingReversal);
        continue;
      }
      await this.writer.assertDateUnlocked(
        booking.locationId,
        original.earnedOn,
        tx,
      );
      const reversal = await this.writer.insert(
        {
          locationId: booking.locationId,
          staffId: original.staffId,
          type: StaffEarningType.CORRECTION,
          source: StaffEarningSource.BOOKING,
          earnedOn: original.earnedOn,
          amount: MoneyUtils.decimal(original.amount).negated(),
          currency: original.currency,
          baseAmount: original.baseAmount,
          ratePercent: original.ratePercent,
          description: original.description,
          reason,
          actorId: actor?.id ?? null,
          actorName: actor?.name ?? null,
          idempotencyKey: this.writer.idempotencyKey({
            kind: 'earningReversal',
            earningId: original.id,
          }),
          compensationPlanId: original.compensationPlanId,
          bookingId: booking.id,
          bookingItemId: original.bookingItemId,
          reversesEarningId: original.id,
        },
        tx,
      );
      reversals.push(reversal);

      if (actor) {
        await this.publishEarningAudit(
          tx,
          StaffEarningReversed,
          {
            earningId: reversal.id,
            reversesEarningId: original.id,
            staffId: original.staffId,
            bookingId: booking.id,
          },
          booking.locationId,
          original.staffId,
          AuditEvent.STAFF_EARNING_REVERSED,
          actor,
          {
            bookingId: booking.id,
            bookingItemId: original.bookingItemId,
            amount: MoneyUtils.format(reversal.amount),
            currency: original.currency,
          },
        );
      }
    }
    return reversals;
  }

  private orderItemByBookingItemId(
    order: OrderWithItems | undefined,
  ): Map<string, string> {
    return new Map(
      order?.items.flatMap((item) =>
        item.bookingItemId ? [[item.bookingItemId, item.id]] : [],
      ) ?? [],
    );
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
        actionType:
          eventType === AuditEvent.STAFF_EARNING_REVERSED
            ? AuditActionType.MODIFY
            : AuditActionType.CREATE,
        payload,
      },
    });
  }
}
